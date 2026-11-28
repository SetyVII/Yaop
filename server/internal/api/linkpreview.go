package api

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"html"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
)

// Stateless OpenGraph + platform-aware link preview endpoint (POST /v1/link-preview).
// Mirrors desktop/src/linkpreview_parse.cpp + linkpreview_fetch.cpp and Android LinkPreviewFetcher
// so YAOP Web gets the exact same rich metadata (YouTube oEmbed, X/Twitter vxtwitter/fxtwitter,
// Reddit vxreddit/Arctic Shift, Instagram crawler/embed, Facebook, TikTok oEmbed, generic OG)
// plus optional cover image bytes to encrypt locally in the vault.
//
// Nothing is logged or persisted on the server; every outbound request is SSRF-guarded.

const (
	linkPreviewMaxHTMLBytes  = 2 * 1024 * 1024 // 2 MiB (covers large SPAs such as YouTube <head>)
	linkPreviewMaxJSONBytes  = 512 * 1024      // 512 KiB
	linkPreviewMaxImageBytes = 4 * 1024 * 1024 // 4 MiB
	linkPreviewMaxRedirects  = 5
)

type linkPreviewRequest struct {
	URL          string `json:"url"`
	IncludeImage bool   `json:"include_image"`
}

type linkPreviewResponse struct {
	URL         string   `json:"url"`
	Title       string   `json:"title"`
	Description string   `json:"description"`
	ImageURL    string   `json:"image_url"`
	SiteName    string   `json:"site_name"`
	FaviconURL  string   `json:"favicon_url"`
	OGType      string   `json:"og_type"`
	MediaType   string   `json:"media_type"`
	Category    string   `json:"category"`
	Topics      []string `json:"topics"`
	HasVideo    bool     `json:"has_video"`
	// Fallback is true when nothing could be read from the page and the fields are guesses
	// (the bare host, "YouTube Video"…). Clients must not overwrite an object with them.
	Fallback    bool   `json:"fallback"`
	ImageBase64 string `json:"image_base64,omitempty"`
	ImageMIME   string `json:"image_mime,omitempty"`
}

type lpHTTPResult struct {
	OK          bool
	StatusCode  int
	FinalURL    *url.URL
	Location    string
	ContentType string
	Body        []byte
}

type lpFetchFn func(ctx context.Context, target string, headers map[string]string, maxBytes int64, followRedirects bool) lpHTTPResult

func (s *Server) handleLinkPreview(w http.ResponseWriter, r *http.Request) {
	deviceID, _ := r.Context().Value(ctxDevice).(string)
	if deviceID == "" {
		deviceID = clientIP(r)
	}
	if retry, serr := s.rate.allowPull(deviceID); serr != nil {
		w.Header().Set("Retry-After", itoa(int(retry.Seconds())))
		writeSyncError(w, serr)
		return
	}

	var req linkPreviewRequest
	if serr := decodeJSON(w, r, &req, 16*1024); serr != nil {
		writeSyncError(w, serr)
		return
	}

	parsed, err := normalizePreviewURL(req.URL)
	if err != nil {
		writeJSONMessage(w, http.StatusBadRequest, "bad_request", "Invalid http(s) URL")
		return
	}

	fetcher := s.linkPreviewFetch
	if fetcher == nil {
		fetcher = defaultSafeLinkFetch
	}

	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()

	res := extractLinkPreview(ctx, parsed, fetcher)
	if res == nil {
		res = &linkPreviewResponse{
			URL:      parsed.String(),
			Title:    lpBareHost(parsed),
			SiteName: lpBareHost(parsed),
			Category: inferWebCategory(parsed, "", "generic"),
			Topics:   []string{},
			Fallback: true,
		}
	}
	if res.Topics == nil {
		res.Topics = []string{}
	}

	if req.IncludeImage && res.ImageURL != "" && !res.Fallback {
		imgBytes, imgMIME := downloadPreviewImage(ctx, res.ImageURL, fetcher)
		if len(imgBytes) > 0 && imgMIME != "" {
			res.ImageBase64 = base64.StdEncoding.EncodeToString(imgBytes)
			res.ImageMIME = imgMIME
		}
	}

	jsonResponse(w, http.StatusOK, res)
}

// ── SSRF-safe outbound HTTP client ───────────────────────────────────────────

func isBlockedIP(ip net.IP) bool {
	if ip == nil {
		return true
	}
	if ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() ||
		ip.IsMulticast() || ip.IsUnspecified() {
		return true
	}
	if ip4 := ip.To4(); ip4 != nil {
		// 100.64.0.0/10 (CGNAT) and 0.0.0.0/8
		if ip4[0] == 0 || (ip4[0] == 100 && ip4[1] >= 64 && ip4[1] <= 127) {
			return true
		}
	}
	return false
}

func isBlockedHost(host string) bool {
	h := strings.ToLower(strings.TrimSpace(host))
	if h == "" || h == "localhost" || strings.HasSuffix(h, ".localhost") ||
		strings.HasSuffix(h, ".local") || strings.HasSuffix(h, ".internal") ||
		h == "metadata.google.internal" {
		return true
	}
	if ip := net.ParseIP(h); ip != nil {
		return isBlockedIP(ip)
	}
	return false
}

func safeDialContext(ctx context.Context, network, addr string) (net.Conn, error) {
	host, port, err := net.SplitHostPort(addr)
	if err != nil {
		return nil, err
	}
	if isBlockedHost(host) {
		return nil, errors.New("blocked host")
	}
	ips, err := net.DefaultResolver.LookupIPAddr(ctx, host)
	if err != nil {
		return nil, err
	}
	dialer := &net.Dialer{Timeout: 6 * time.Second}
	for _, ipAddr := range ips {
		if isBlockedIP(ipAddr.IP) {
			return nil, errors.New("blocked IP")
		}
	}
	for _, ipAddr := range ips {
		conn, dialErr := dialer.DialContext(ctx, network, net.JoinHostPort(ipAddr.IP.String(), port))
		if dialErr == nil {
			return conn, nil
		}
		err = dialErr
	}
	if err == nil {
		err = errors.New("no resolvable IP")
	}
	return nil, err
}

func defaultSafeLinkFetch(ctx context.Context, target string, headers map[string]string, maxBytes int64, followRedirects bool) lpHTTPResult {
	u, err := url.Parse(target)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || isBlockedHost(u.Hostname()) {
		return lpHTTPResult{}
	}

	transport := &http.Transport{
		DialContext:           safeDialContext,
		ForceAttemptHTTP2:     true,
		MaxIdleConns:          4,
		TLSHandshakeTimeout:   5 * time.Second,
		ResponseHeaderTimeout: 7 * time.Second,
	}
	defer transport.CloseIdleConnections()

	client := &http.Client{
		Transport: transport,
		Timeout:   8 * time.Second,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if !followRedirects {
				return http.ErrUseLastResponse
			}
			if len(via) >= linkPreviewMaxRedirects {
				return errors.New("too many redirects")
			}
			if req.URL.Scheme != "http" && req.URL.Scheme != "https" {
				return errors.New("invalid redirect scheme")
			}
			if isBlockedHost(req.URL.Hostname()) {
				return errors.New("blocked redirect host")
			}
			return nil
		},
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return lpHTTPResult{}
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}

	resp, err := client.Do(req)
	if err != nil {
		return lpHTTPResult{}
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(io.LimitReader(resp.Body, maxBytes))
	finalURL := resp.Request.URL
	if finalURL == nil {
		finalURL = u
	}
	loc := ""
	if rawLoc := resp.Header.Get("Location"); rawLoc != "" {
		if resolved, parseErr := finalURL.Parse(rawLoc); parseErr == nil {
			loc = resolved.String()
		}
	}

	ok := resp.StatusCode >= 200 && resp.StatusCode < 300
	if !followRedirects && resp.StatusCode >= 300 && resp.StatusCode < 400 {
		ok = true
	}
	return lpHTTPResult{
		OK:          ok,
		StatusCode:  resp.StatusCode,
		FinalURL:    finalURL,
		Location:    loc,
		ContentType: resp.Header.Get("Content-Type"),
		Body:        body,
	}
}

// ── Request headers (matching desktop/src/linkpreview_parse.cpp) ─────────────

func lpOGScraperHeaders() map[string]string {
	return map[string]string{
		"User-Agent":      "Mozilla/5.0 (compatible; YAOPBot/1.0; +https://yaop.app)",
		"Accept":          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
		"Accept-Language": "es,en-US;q=0.9,en;q=0.8",
	}
}

func lpSocialCrawlerHeaders() map[string]string {
	return map[string]string{
		"User-Agent":      "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
		"Accept":          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
		"Accept-Language": "en-US,en;q=0.9",
	}
}

func lpBotHeaders() map[string]string {
	return map[string]string{
		"User-Agent": "WhatsApp/2.23.20.0",
		"Accept":     "text/html,application/xhtml+xml,*/*;q=0.8",
	}
}

func lpJSONHeaders() map[string]string {
	return map[string]string{
		"User-Agent": "Mozilla/5.0 (compatible; YAOPBot/1.0)",
		"Accept":     "application/json",
	}
}

func lpImageHeaders(u *url.URL) map[string]string {
	h := map[string]string{
		"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
		"Accept":     "image/webp,image/avif,image/apng,image/*,*/*;q=0.8",
	}
	if u != nil && u.Host != "" {
		h["Referer"] = u.Scheme + "://" + u.Host + "/"
	}
	return h
}

// ── Pure URL & platform helpers ──────────────────────────────────────────────

func normalizePreviewURL(raw string) (*url.URL, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return nil, errors.New("empty url")
	}
	u, err := url.Parse(s)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" {
		return nil, errors.New("invalid url")
	}
	if isBlockedHost(u.Hostname()) {
		return nil, errors.New("blocked host")
	}
	return u, nil
}

func lpBareHost(u *url.URL) string {
	if u == nil {
		return ""
	}
	h := strings.ToLower(u.Hostname())
	h = strings.TrimPrefix(h, "www.")
	h = strings.TrimPrefix(h, "m.")
	return h
}

func cleanImageURL(raw string) string {
	s := strings.TrimSpace(html.UnescapeString(raw))
	if s == "" {
		return ""
	}
	if strings.HasPrefix(s, "//") {
		s = "https:" + s
	}
	u, err := url.Parse(s)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" {
		return ""
	}
	return u.String()
}

var reYTId = regexp.MustCompile(`^[A-Za-z0-9_-]{11}$`)

func extractYouTubeVideoID(u *url.URL) string {
	h := lpBareHost(u)
	if h == "youtu.be" {
		seg := strings.Trim(u.Path, "/")
		if idx := strings.IndexByte(seg, '/'); idx >= 0 {
			seg = seg[:idx]
		}
		if reYTId.MatchString(seg) {
			return seg
		}
		return ""
	}
	if h == "youtube.com" || strings.HasSuffix(h, ".youtube.com") || h == "youtube-nocookie.com" {
		if v := u.Query().Get("v"); reYTId.MatchString(v) {
			return v
		}
		parts := strings.Split(strings.Trim(u.Path, "/"), "/")
		if len(parts) >= 2 {
			switch strings.ToLower(parts[0]) {
			case "shorts", "embed", "live", "v":
				if reYTId.MatchString(parts[1]) {
					return parts[1]
				}
			}
		}
	}
	return ""
}

func isRedditURL(u *url.URL) bool {
	h := lpBareHost(u)
	return h == "reddit.com" || strings.HasSuffix(h, ".reddit.com") || h == "redd.it" || h == "v.redd.it"
}

func isInstagramURL(u *url.URL) bool {
	h := lpBareHost(u)
	return h == "instagram.com" || strings.HasSuffix(h, ".instagram.com") || h == "instagr.am"
}

func isFacebookURL(u *url.URL) bool {
	h := lpBareHost(u)
	return h == "facebook.com" || strings.HasSuffix(h, ".facebook.com") || h == "fb.watch" || h == "fb.com" || h == "fb.me"
}

func isTwitterOrXURL(u *url.URL) bool {
	h := lpBareHost(u)
	return h == "x.com" || h == "twitter.com" || strings.HasSuffix(h, ".twitter.com") || h == "mobile.twitter.com"
}

func isTikTokURL(u *url.URL) bool {
	h := lpBareHost(u)
	return h == "tiktok.com" || strings.HasSuffix(h, ".tiktok.com")
}

var reRedditPostID = regexp.MustCompile(`/comments/([a-zA-Z0-9]+)`)

func extractRedditPostID(u *url.URL) string {
	if m := reRedditPostID.FindStringSubmatch(u.Path); len(m) == 2 {
		return m[1]
	}
	if lpBareHost(u) == "redd.it" {
		seg := strings.Trim(u.Path, "/")
		if seg != "" && !strings.Contains(seg, "/") {
			return seg
		}
	}
	return ""
}

var reIGShortcode = regexp.MustCompile(`/(?:p|reel|reels|tv)/([A-Za-z0-9_-]+)`)

func extractInstagramShortcode(u *url.URL) string {
	if m := reIGShortcode.FindStringSubmatch(u.Path); len(m) == 2 {
		return m[1]
	}
	return ""
}

var reTwitterStatus = regexp.MustCompile(`^/([^/]+)/status/(\d+)`)

func extractTwitterStatus(u *url.URL) (user, id string) {
	if m := reTwitterStatus.FindStringSubmatch(u.Path); len(m) == 3 {
		return m[1], m[2]
	}
	return "", ""
}

func isBlockedTitle(title string) bool {
	t := strings.ToLower(strings.TrimSpace(title))
	if t == "" {
		return true
	}
	blocked := []string{
		"just a moment...", "attention required!", "access denied", "403 forbidden",
		"404 not found", "page not found", "log in or sign up", "login", "sign in",
		"instagram", "facebook", "reddit - dive into anything", "x", "twitter",
		"tiktok - make your day", "robot or human?", "verify you are human",
	}
	for _, b := range blocked {
		if t == b {
			return true
		}
	}
	return false
}

var reRedditSuffix = regexp.MustCompile(`\s*[:\-|]\s*r/[A-Za-z0-9_]+\s*$`)

func cleanRedditTitle(raw string) string {
	s := strings.TrimSpace(reRedditSuffix.ReplaceAllString(raw, ""))
	s = strings.TrimSuffix(s, " : Reddit")
	return strings.TrimSpace(s)
}

func cleanFacebookTitle(raw string) string {
	s := strings.TrimSpace(raw)
	for _, suf := range []string{" | Facebook", " - Facebook", " on Facebook"} {
		s = strings.TrimSuffix(s, suf)
	}
	return strings.TrimSpace(s)
}

func cleanInstagramTitle(raw string) string {
	s := strings.TrimSpace(raw)
	for _, suf := range []string{" • Instagram photos and videos", " • Instagram reel", " | Instagram", " - Instagram"} {
		s = strings.TrimSuffix(s, suf)
	}
	return strings.TrimSpace(s)
}

var reIGCaption = regexp.MustCompile(`(?s)^\s*[\d.,KkMm]+\s+likes?,\s*[\d.,KkMm]+\s+comments?\s*-\s*.+?:\s*"(.+)"\s*\.?\s*$`)

func instagramCaption(desc string) string {
	if m := reIGCaption.FindStringSubmatch(desc); len(m) == 2 {
		return strings.TrimSpace(m[1])
	}
	return ""
}

func titleFromCaption(caption string, maxChars int) string {
	line := strings.TrimSpace(caption)
	if nl := strings.IndexByte(line, '\n'); nl >= 0 {
		line = strings.TrimSpace(line[:nl])
	}
	runes := []rune(line)
	if len(runes) <= maxChars {
		return line
	}
	cut := string(runes[:maxChars])
	if sp := strings.LastIndexByte(cut, ' '); sp > maxChars/2 {
		cut = cut[:sp]
	}
	return strings.TrimSpace(cut) + "…"
}

// ── HTML OpenGraph / Twitter Card / <title> parser ───────────────────────────

var (
	reMetaTag    = regexp.MustCompile(`(?is)<meta\s+[^>]*>`)
	reAttr       = regexp.MustCompile(`(?is)([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>` + "`" + `]+))`)
	reTitleTag   = regexp.MustCompile(`(?is)<title[^>]*>(.*?)</title>`)
	reLinkIcon   = regexp.MustCompile(`(?is)<link\s+[^>]*rel\s*=\s*["'][^"']*icon[^"']*["'][^>]*>`)
	reIGEmbedImg = regexp.MustCompile(`(?is)<img[^>]+class\s*=\s*["'][^"']*EmbeddedMediaImage[^"']*["'][^>]*src\s*=\s*["']([^"']+)["']`)
)

func parseHTMLAttrs(tag string) map[string]string {
	out := make(map[string]string)
	for _, m := range reAttr.FindAllStringSubmatch(tag, -1) {
		key := strings.ToLower(m[1])
		val := m[2]
		if val == "" {
			val = m[3]
		}
		if val == "" {
			val = m[4]
		}
		out[key] = strings.TrimSpace(html.UnescapeString(val))
	}
	return out
}

func parseOpenGraphHTML(raw []byte, baseURL *url.URL) *linkPreviewResponse {
	text := string(raw)
	meta := make(map[string]string)
	hasVideo := false

	for _, tag := range reMetaTag.FindAllString(text, 500) {
		attrs := parseHTMLAttrs(tag)
		content := strings.TrimSpace(attrs["content"])
		if content == "" {
			continue
		}
		key := strings.ToLower(attrs["property"])
		if key == "" {
			key = strings.ToLower(attrs["name"])
		}
		if key == "" {
			continue
		}
		if strings.HasPrefix(key, "og:video") {
			hasVideo = true
		}
		if _, exists := meta[key]; !exists {
			meta[key] = content
		}
	}

	title := firstNonEmpty(meta["og:title"], meta["twitter:title"])
	if title == "" {
		if m := reTitleTag.FindStringSubmatch(text); len(m) == 2 {
			title = strings.TrimSpace(html.UnescapeString(m[1]))
		}
	}
	desc := firstNonEmpty(meta["og:description"], meta["twitter:description"], meta["description"])
	img := firstNonEmpty(meta["og:image:secure_url"], meta["og:image"], meta["twitter:image:src"], meta["twitter:image"])
	if img != "" && baseURL != nil {
		if resolved, err := baseURL.Parse(img); err == nil {
			img = resolved.String()
		}
	}
	img = cleanImageURL(img)

	siteName := firstNonEmpty(meta["og:site_name"], lpBareHost(baseURL))
	ogType := strings.ToLower(meta["og:type"])
	if strings.HasPrefix(ogType, "video") {
		hasVideo = true
	}

	favicon := ""
	if iconTag := reLinkIcon.FindString(text); iconTag != "" {
		attrs := parseHTMLAttrs(iconTag)
		if href := attrs["href"]; href != "" && baseURL != nil {
			if resolved, err := baseURL.Parse(href); err == nil {
				favicon = resolved.String()
			}
		}
	}
	if favicon == "" && baseURL != nil {
		favicon = baseURL.Scheme + "://" + baseURL.Host + "/favicon.ico"
	}

	if title == "" && desc == "" && img == "" {
		return nil
	}
	if isBlockedTitle(title) {
		title = ""
	}
	mediaType := "generic"
	return &linkPreviewResponse{
		URL:         baseURL.String(),
		Title:       title,
		Description: desc,
		ImageURL:    img,
		SiteName:    siteName,
		FaviconURL:  favicon,
		OGType:      ogType,
		MediaType:   mediaType,
		Category:    inferWebCategory(baseURL, ogType, mediaType),
		Topics:      inferWebTopics(baseURL, title, desc),
		HasVideo:    hasVideo,
	}
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if s := strings.TrimSpace(v); s != "" {
			return s
		}
	}
	return ""
}

// ── Platform extraction pipelines ────────────────────────────────────────────

func extractLinkPreview(ctx context.Context, u *url.URL, fetch lpFetchFn) *linkPreviewResponse {
	if vid := extractYouTubeVideoID(u); vid != "" {
		return fetchYouTubePreview(ctx, u, vid, fetch)
	}
	if isRedditURL(u) {
		return fetchRedditPreview(ctx, u, fetch)
	}
	if isInstagramURL(u) {
		return fetchInstagramPreview(ctx, u, fetch)
	}
	if isFacebookURL(u) {
		return fetchFacebookPreview(ctx, u, fetch)
	}
	if isTwitterOrXURL(u) {
		return fetchTwitterPreview(ctx, u, fetch)
	}
	if isTikTokURL(u) {
		return fetchTikTokPreview(ctx, u, fetch)
	}
	return fetchGenericPreview(ctx, u, fetch)
}

func resolveShortRedirects(ctx context.Context, start *url.URL, fetch lpFetchFn) *url.URL {
	cur := start
	for i := 0; i < linkPreviewMaxRedirects; i++ {
		res := fetch(ctx, cur.String(), lpBotHeaders(), 4096, false)
		if res.StatusCode >= 300 && res.StatusCode < 400 && res.Location != "" {
			next, err := normalizePreviewURL(res.Location)
			if err == nil && next.String() != cur.String() {
				cur = next
				continue
			}
		}
		if res.FinalURL != nil {
			cur = res.FinalURL
		}
		break
	}
	return cur
}

func fetchYouTubePreview(ctx context.Context, u *url.URL, videoID string, fetch lpFetchFn) *linkPreviewResponse {
	oembedURL := "https://www.youtube.com/oembed?url=" + url.QueryEscape("https://www.youtube.com/watch?v="+videoID) + "&format=json"
	res := fetch(ctx, oembedURL, lpJSONHeaders(), linkPreviewMaxJSONBytes, true)
	if res.OK && len(res.Body) > 0 {
		var payload struct {
			Title        string `json:"title"`
			AuthorName   string `json:"author_name"`
			ThumbnailURL string `json:"thumbnail_url"`
		}
		if err := json.Unmarshal(res.Body, &payload); err == nil && strings.TrimSpace(payload.Title) != "" {
			img := cleanImageURL(payload.ThumbnailURL)
			if img == "" {
				img = "https://i.ytimg.com/vi/" + videoID + "/hqdefault.jpg"
			}
			desc := ""
			if strings.TrimSpace(payload.AuthorName) != "" {
				desc = payload.AuthorName
			}
			return &linkPreviewResponse{
				URL:         u.String(),
				Title:       strings.TrimSpace(payload.Title),
				Description: desc,
				ImageURL:    img,
				SiteName:    "YouTube",
				FaviconURL:  "https://www.youtube.com/favicon.ico",
				OGType:      "video.other",
				MediaType:   "youtube",
				Category:    "video",
				Topics:      inferWebTopics(u, payload.Title, desc),
				HasVideo:    true,
			}
		}
	}

	// Fallback: direct HTML OG
	if htmlData := fetchGenericPreview(ctx, u, fetch); htmlData != nil && htmlData.Title != "" {
		if htmlData.ImageURL == "" {
			htmlData.ImageURL = "https://i.ytimg.com/vi/" + videoID + "/hqdefault.jpg"
		}
		htmlData.SiteName = "YouTube"
		htmlData.FaviconURL = "https://www.youtube.com/favicon.ico"
		htmlData.OGType = "video.other"
		htmlData.MediaType = "youtube"
		htmlData.Category = "video"
		htmlData.HasVideo = true
		return htmlData
	}

	title := "YouTube Video"
	if strings.Contains(strings.ToLower(u.Path), "/shorts/") {
		title = "YouTube Short"
	}
	return &linkPreviewResponse{
		URL:        u.String(),
		Title:      title,
		ImageURL:   "https://i.ytimg.com/vi/" + videoID + "/hqdefault.jpg",
		SiteName:   "YouTube",
		FaviconURL: "https://www.youtube.com/favicon.ico",
		OGType:     "video.other",
		MediaType:  "youtube",
		Category:   "video",
		Topics:     []string{},
		HasVideo:   true,
		Fallback:   true,
	}
}

func fetchRedditPreview(ctx context.Context, u *url.URL, fetch lpFetchFn) *linkPreviewResponse {
	canon := u
	h := lpBareHost(u)
	if h == "redd.it" || h == "v.redd.it" || strings.Contains(strings.ToLower(u.Path), "/s/") {
		canon = resolveShortRedirects(ctx, u, fetch)
	}
	isVideo := strings.Contains(strings.ToLower(canon.String()), "v.redd.it") || strings.Contains(strings.ToLower(canon.Path), "/video/")

	var direct, vx *linkPreviewResponse
	if r1 := fetch(ctx, canon.String(), lpOGScraperHeaders(), linkPreviewMaxHTMLBytes, true); r1.OK {
		if r1.FinalURL != nil {
			canon = r1.FinalURL
		}
		direct = parseOpenGraphHTML(r1.Body, canon)
		if direct != nil && direct.HasVideo {
			isVideo = true
		}
	}

	vxURL := *canon
	vxURL.Host = "vxreddit.com"
	if r2 := fetch(ctx, vxURL.String(), lpBotHeaders(), linkPreviewMaxHTMLBytes, true); r2.OK {
		vx = parseOpenGraphHTML(r2.Body, canon)
		if vx != nil && vx.HasVideo {
			isVideo = true
		}
	}

	var archTitle, archDesc, archImg string
	candidateImg := firstNonEmpty(ptrImg(vx), ptrImg(direct))
	if candidateImg == "" {
		if postID := extractRedditPostID(canon); postID != "" {
			archURL := "https://arctic-shift.photon-reddit.com/api/posts/ids?ids=" + url.QueryEscape(postID)
			if r3 := fetch(ctx, archURL, lpJSONHeaders(), linkPreviewMaxJSONBytes, true); r3.OK {
				var arch struct {
					Data []struct {
						Title     string `json:"title"`
						Selftext  string `json:"selftext"`
						Thumbnail string `json:"thumbnail"`
						URL       string `json:"url"`
						IsVideo   bool   `json:"is_video"`
					} `json:"data"`
				}
				if json.Unmarshal(r3.Body, &arch) == nil && len(arch.Data) > 0 {
					p := arch.Data[0]
					archTitle = p.Title
					archDesc = p.Selftext
					if p.IsVideo {
						isVideo = true
					}
					if strings.HasPrefix(p.URL, "https://i.redd.it/") || strings.HasPrefix(p.URL, "https://i.imgur.com/") {
						archImg = p.URL
					} else if strings.HasPrefix(p.Thumbnail, "http") {
						archImg = p.Thumbnail
					}
				}
			}
		}
	}

	title := cleanRedditTitle(firstNonEmpty(ptrTitle(vx), ptrTitle(direct), archTitle))
	if title == "" {
		if isVideo {
			title = "Reddit Video"
		} else {
			title = "Reddit Post"
		}
	}
	desc := firstNonEmpty(ptrDesc(vx), ptrDesc(direct), archDesc)
	img := cleanImageURL(firstNonEmpty(ptrImg(vx), ptrImg(direct), archImg))
	mediaType := "reddit"
	ogType := "article"
	if isVideo {
		mediaType = "reddit_video"
		ogType = "video.other"
	}
	return &linkPreviewResponse{
		URL:         canon.String(),
		Title:       title,
		Description: desc,
		ImageURL:    img,
		SiteName:    "Reddit",
		FaviconURL:  "https://www.redditstatic.com/shreddit/assets/favicon/192x192.png",
		OGType:      ogType,
		MediaType:   mediaType,
		Category:    inferWebCategory(canon, ogType, mediaType),
		Topics:      inferWebTopics(canon, title, desc),
		HasVideo:    isVideo,
	}
}

func fetchInstagramPreview(ctx context.Context, u *url.URL, fetch lpFetchFn) *linkPreviewResponse {
	canon := u
	if lpBareHost(u) == "instagr.am" || strings.Contains(strings.ToLower(u.Path), "/share/") {
		canon = resolveShortRedirects(ctx, u, fetch)
	}
	pLower := strings.ToLower(canon.Path)
	isReel := strings.Contains(pLower, "/reel/") || strings.Contains(pLower, "/reels/")

	var botData *linkPreviewResponse
	if r1 := fetch(ctx, canon.String(), lpSocialCrawlerHeaders(), linkPreviewMaxHTMLBytes, true); r1.OK {
		if r1.FinalURL != nil {
			canon = r1.FinalURL
			if strings.Contains(strings.ToLower(canon.Path), "/reel") {
				isReel = true
			}
		}
		botData = parseOpenGraphHTML(r1.Body, canon)
	}

	img := ptrImg(botData)
	if img == "" {
		if sc := extractInstagramShortcode(canon); sc != "" {
			embedURL := "https://www.instagram.com/p/" + sc + "/embed/captioned/"
			if r2 := fetch(ctx, embedURL, lpOGScraperHeaders(), linkPreviewMaxHTMLBytes, true); r2.OK {
				if m := reIGEmbedImg.FindStringSubmatch(string(r2.Body)); len(m) == 2 {
					img = cleanImageURL(m[1])
				}
			}
		}
	}

	title := cleanInstagramTitle(ptrTitle(botData))
	desc := ptrDesc(botData)
	if capText := instagramCaption(desc); capText != "" {
		title = titleFromCaption(capText, 100)
		desc = capText
	}
	if title == "" {
		if isReel {
			title = "Instagram Reel"
		} else {
			title = "Instagram Post"
		}
	}
	mediaType := "instagram_post"
	ogType := "article"
	if isReel {
		mediaType = "instagram_reel"
		ogType = "video.other"
	}
	return &linkPreviewResponse{
		URL:         canon.String(),
		Title:       title,
		Description: desc,
		ImageURL:    img,
		SiteName:    "Instagram",
		FaviconURL:  "https://www.instagram.com/favicon.ico",
		OGType:      ogType,
		MediaType:   mediaType,
		Category:    inferWebCategory(canon, ogType, mediaType),
		Topics:      inferWebTopics(canon, title, desc),
		HasVideo:    isReel,
	}
}

func fetchFacebookPreview(ctx context.Context, u *url.URL, fetch lpFetchFn) *linkPreviewResponse {
	canon := u
	h := lpBareHost(u)
	if h == "fb.watch" || h == "fb.me" || h == "fb.com" || strings.Contains(strings.ToLower(u.Path), "/share/") {
		canon = resolveShortRedirects(ctx, u, fetch)
	}
	var data *linkPreviewResponse
	if r1 := fetch(ctx, canon.String(), lpOGScraperHeaders(), linkPreviewMaxHTMLBytes, true); r1.OK {
		if r1.FinalURL != nil {
			canon = r1.FinalURL
		}
		data = parseOpenGraphHTML(r1.Body, canon)
	}
	uLower := strings.ToLower(canon.String())
	isVideo := strings.Contains(uLower, "/watch") || strings.Contains(uLower, "/reel") ||
		strings.Contains(uLower, "fb.watch") || (data != nil && data.HasVideo)
	title := cleanFacebookTitle(ptrTitle(data))
	if title == "" {
		if isVideo {
			title = "Facebook Video"
		} else {
			title = "Facebook Post"
		}
	}
	desc := ptrDesc(data)
	mediaType := "facebook"
	ogType := "article"
	if isVideo {
		mediaType = "facebook_video"
		ogType = "video.other"
	}
	return &linkPreviewResponse{
		URL:         canon.String(),
		Title:       title,
		Description: desc,
		ImageURL:    ptrImg(data),
		SiteName:    "Facebook",
		FaviconURL:  "https://static.xx.fbcdn.net/rsrc.php/y1/r/ay1hV6OlegS.ico",
		OGType:      ogType,
		MediaType:   mediaType,
		Category:    inferWebCategory(canon, ogType, mediaType),
		Topics:      inferWebTopics(canon, title, desc),
		HasVideo:    isVideo,
	}
}

func fetchTwitterPreview(ctx context.Context, u *url.URL, fetch lpFetchFn) *linkPreviewResponse {
	user, statusID := extractTwitterStatus(u)
	if user != "" && statusID != "" {
		apiURL := "https://api.vxtwitter.com/" + url.PathEscape(user) + "/status/" + statusID
		if r1 := fetch(ctx, apiURL, lpJSONHeaders(), linkPreviewMaxJSONBytes, true); r1.OK {
			var payload struct {
				Text        string   `json:"text"`
				UserName    string   `json:"user_name"`
				UserScreen  string   `json:"user_screen_name"`
				MediaURLs   []string `json:"mediaURLs"`
				MediaExtend []struct {
					ThumbnailURL string `json:"thumbnail_url"`
					Type         string `json:"type"`
				} `json:"media_extended"`
			}
			if json.Unmarshal(r1.Body, &payload) == nil && (payload.Text != "" || payload.UserName != "") {
				handle := firstNonEmpty(payload.UserScreen, user)
				title := firstNonEmpty(payload.UserName, "@"+handle) + " (@" + handle + ")"
				img := ""
				hasVid := false
				for _, m := range payload.MediaExtend {
					if m.Type == "video" || m.Type == "gif" {
						hasVid = true
					}
					if img == "" && m.ThumbnailURL != "" {
						img = cleanImageURL(m.ThumbnailURL)
					}
				}
				if img == "" && len(payload.MediaURLs) > 0 {
					img = cleanImageURL(payload.MediaURLs[0])
				}
				return &linkPreviewResponse{
					URL:         u.String(),
					Title:       title,
					Description: strings.TrimSpace(payload.Text),
					ImageURL:    img,
					SiteName:    "X (Twitter)",
					FaviconURL:  "https://abs.twimg.com/favicons/twitter.3.ico",
					OGType:      "article",
					MediaType:   "twitter",
					Category:    "social_post",
					Topics:      inferWebTopics(u, title, payload.Text),
					HasVideo:    hasVid,
				}
			}
		}
	}

	// Fallback: fxtwitter OG
	fx := *u
	fx.Host = "fxtwitter.com"
	if r2 := fetch(ctx, fx.String(), lpBotHeaders(), linkPreviewMaxHTMLBytes, true); r2.OK {
		if parsed := parseOpenGraphHTML(r2.Body, u); parsed != nil && parsed.Title != "" {
			parsed.SiteName = "X (Twitter)"
			parsed.FaviconURL = "https://abs.twimg.com/favicons/twitter.3.ico"
			parsed.MediaType = "twitter"
			parsed.Category = "social_post"
			return parsed
		}
	}

	// Direct fallback
	var direct *linkPreviewResponse
	if r3 := fetch(ctx, u.String(), lpSocialCrawlerHeaders(), linkPreviewMaxHTMLBytes, true); r3.OK {
		direct = parseOpenGraphHTML(r3.Body, u)
	}
	title := ptrTitle(direct)
	if title == "" {
		if user != "" {
			title = "Post on X by @" + user
		} else {
			title = "Post on X"
		}
	}
	return &linkPreviewResponse{
		URL:         u.String(),
		Title:       title,
		Description: ptrDesc(direct),
		ImageURL:    ptrImg(direct),
		SiteName:    "X (Twitter)",
		FaviconURL:  "https://abs.twimg.com/favicons/twitter.3.ico",
		OGType:      "article",
		MediaType:   "twitter",
		Category:    "social_post",
		Topics:      inferWebTopics(u, title, ptrDesc(direct)),
	}
}

func fetchTikTokPreview(ctx context.Context, u *url.URL, fetch lpFetchFn) *linkPreviewResponse {
	oembedURL := "https://www.tiktok.com/oembed?url=" + url.QueryEscape(u.String())
	if r1 := fetch(ctx, oembedURL, lpJSONHeaders(), linkPreviewMaxJSONBytes, true); r1.OK {
		var payload struct {
			Title        string `json:"title"`
			AuthorName   string `json:"author_name"`
			ThumbnailURL string `json:"thumbnail_url"`
		}
		if json.Unmarshal(r1.Body, &payload) == nil && strings.TrimSpace(payload.Title) != "" {
			return &linkPreviewResponse{
				URL:         u.String(),
				Title:       strings.TrimSpace(payload.Title),
				Description: strings.TrimSpace(payload.AuthorName),
				ImageURL:    cleanImageURL(payload.ThumbnailURL),
				SiteName:    "TikTok",
				FaviconURL:  "https://www.tiktok.com/favicon.ico",
				OGType:      "video.other",
				MediaType:   "tiktok",
				Category:    "video",
				Topics:      inferWebTopics(u, payload.Title, payload.AuthorName),
				HasVideo:    true,
			}
		}
	}
	return fetchGenericPreview(ctx, u, fetch)
}

func fetchGenericPreview(ctx context.Context, u *url.URL, fetch lpFetchFn) *linkPreviewResponse {
	res := fetch(ctx, u.String(), lpOGScraperHeaders(), linkPreviewMaxHTMLBytes, true)
	if !res.OK || len(res.Body) == 0 {
		return nil
	}
	finalURL := u
	if res.FinalURL != nil {
		finalURL = res.FinalURL
	}
	ct := strings.ToLower(strings.TrimSpace(strings.Split(res.ContentType, ";")[0]))
	if !strings.HasPrefix(ct, "image/") {
		detected := http.DetectContentType(res.Body)
		if strings.HasPrefix(detected, "image/") {
			ct = detected
		}
	}
	if strings.HasPrefix(ct, "image/") {
		seg := strings.Trim(finalURL.Path, "/")
		title := lpBareHost(finalURL)
		if idx := strings.LastIndexByte(seg, '/'); idx >= 0 && idx+1 < len(seg) {
			title = seg[idx+1:]
		} else if seg != "" {
			title = seg
		}
		return &linkPreviewResponse{
			URL:       finalURL.String(),
			Title:     title,
			ImageURL:  finalURL.String(),
			SiteName:  lpBareHost(finalURL),
			MediaType: "image",
			Topics:    []string{},
		}
	}
	return parseOpenGraphHTML(res.Body, finalURL)
}

func downloadPreviewImage(ctx context.Context, rawURL string, fetch lpFetchFn) ([]byte, string) {
	clean := cleanImageURL(rawURL)
	if clean == "" {
		return nil, ""
	}
	u, err := normalizePreviewURL(clean)
	if err != nil {
		return nil, ""
	}

	tryDownload := func(target *url.URL) ([]byte, string) {
		res := fetch(ctx, target.String(), lpImageHeaders(target), linkPreviewMaxImageBytes, true)
		if !res.OK || len(res.Body) < 64 {
			return nil, ""
		}
		ct := strings.ToLower(strings.TrimSpace(strings.Split(res.ContentType, ";")[0]))
		if !strings.HasPrefix(ct, "image/") {
			ct = http.DetectContentType(res.Body)
			if !strings.HasPrefix(ct, "image/") {
				return nil, ""
			}
		}
		return res.Body, ct
	}

	// Upgrade YouTube hqdefault.jpg (480x360 letterboxed) to maxresdefault.jpg (1280x720) with fallback.
	host := strings.ToLower(u.Hostname())
	if (host == "i.ytimg.com" || host == "img.youtube.com") && strings.HasSuffix(strings.ToLower(u.Path), "/hqdefault.jpg") {
		hi := *u
		hi.Path = u.Path[:len(u.Path)-len("/hqdefault.jpg")] + "/maxresdefault.jpg"
		if bytes, ct := tryDownload(&hi); len(bytes) > 0 {
			return bytes, ct
		}
	}
	return tryDownload(u)
}

func ptrTitle(p *linkPreviewResponse) string {
	if p == nil {
		return ""
	}
	return p.Title
}

func ptrDesc(p *linkPreviewResponse) string {
	if p == nil {
		return ""
	}
	return p.Description
}

func ptrImg(p *linkPreviewResponse) string {
	if p == nil {
		return ""
	}
	return p.ImageURL
}

// ── Category & Topic inference (matching desktop/src/linkpreview_parse.cpp) ──

func inferWebCategory(u *url.URL, ogType, mediaType string) string {
	switch mediaType {
	case "youtube", "tiktok", "reddit_video", "instagram_reel", "facebook_video":
		return "video"
	}
	host := lpBareHost(u)
	p := ""
	if u != nil {
		p = strings.ToLower(u.Path)
	}
	t := strings.ToLower(ogType)

	if host == "youtube.com" || host == "youtu.be" || host == "vimeo.com" || host == "twitch.tv" ||
		host == "tiktok.com" || host == "fb.watch" || strings.HasSuffix(host, ".youtube.com") ||
		((host == "facebook.com" || strings.HasSuffix(host, ".facebook.com")) &&
			(strings.Contains(p, "/watch") || strings.Contains(p, "/reel") || strings.Contains(p, "/videos"))) ||
		((host == "instagram.com" || host == "instagr.am") &&
			(strings.Contains(p, "/reel/") || strings.Contains(p, "/reels/"))) ||
		strings.HasPrefix(t, "video") {
		return "video"
	}
	if host == "github.com" || host == "gitlab.com" || host == "codeberg.org" || host == "bitbucket.org" {
		return "repository"
	}
	if strings.HasPrefix(host, "docs.") || strings.HasPrefix(host, "doc.") ||
		strings.HasPrefix(host, "developer.") || host == "devdocs.io" ||
		strings.Contains(p, "/docs/") || strings.Contains(p, "/reference/") {
		return "documentation"
	}
	if host == "stackoverflow.com" || strings.HasSuffix(host, ".stackexchange.com") || host == "quora.com" {
		return "q_a"
	}
	if host == "reddit.com" || host == "redd.it" || strings.HasSuffix(host, ".reddit.com") ||
		host == "news.ycombinator.com" || strings.Contains(host, "discourse") || strings.HasPrefix(host, "forum.") {
		return "forum_thread"
	}
	if host == "x.com" || host == "twitter.com" || host == "instagram.com" || host == "instagr.am" ||
		host == "facebook.com" || host == "fb.com" || host == "fb.me" || host == "threads.net" ||
		host == "bsky.app" || host == "mastodon.social" || host == "linkedin.com" {
		return "social_post"
	}
	if host == "open.spotify.com" || host == "podcasts.apple.com" || host == "changelog.com" || strings.Contains(p, "/podcast") {
		return "podcast"
	}
	if strings.HasPrefix(host, "amazon.") || strings.HasPrefix(host, "ebay.") || host == "aliexpress.com" || t == "product" {
		return "product"
	}
	if host == "udemy.com" || host == "coursera.org" || host == "edx.org" || strings.Contains(p, "/course") {
		return "course"
	}
	if host == "medium.com" || strings.HasSuffix(host, ".substack.com") || strings.HasSuffix(host, ".blogspot.com") || strings.Contains(p, "/blog/") {
		return "blog_post"
	}
	if host == "arxiv.org" || strings.HasSuffix(host, ".wikipedia.org") || t == "article" {
		return "article"
	}
	return ""
}

func inferWebTopics(u *url.URL, title, desc string) []string {
	host := ""
	if u != nil {
		host = u.Host
	}
	hay := strings.ToLower(host + " " + title + " " + desc)
	topics := []string{}
	addIf := func(id string, needles ...string) {
		if len(topics) >= 2 {
			return
		}
		for _, n := range needles {
			if strings.Contains(hay, n) {
				topics = append(topics, id)
				return
			}
		}
	}
	addIf("ai_ml", "llm", "ai ", "machine learning", "neural", "claude", "openai", "gpt", "deepseek", "transformer")
	addIf("programming", "github.com", "gitlab.com", "c++", "kotlin", "golang", "rust", "python", "javascript", "typescript", "sqlite", "api", "compiler")
	addIf("design", "figma", "typography", "ui/ux", "design system", "css", "svg", "dribbble", "behance")
	addIf("productivity", "zettelkasten", "pkm", "note-taking", "local-first", "obsidian", "capacities", "workflow")
	addIf("science", "arxiv.org", "physics", "biology", "quantum", "paper", "research")
	return topics
}

package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
)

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

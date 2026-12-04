package api

import (
	"html"
	"net/url"
	"regexp"
	"strings"
)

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

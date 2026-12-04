package api

import (
	"errors"
	"html"
	"net/url"
	"regexp"
	"strings"
)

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

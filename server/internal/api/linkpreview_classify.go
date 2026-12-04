package api

import (
	"net/url"
	"strings"
)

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

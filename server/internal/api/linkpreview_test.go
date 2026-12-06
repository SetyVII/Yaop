package api

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func newTestLinkPreviewServer(t *testing.T, mock lpFetchFn) (*Server, string) {
	t.Helper()
	srv, _, token, cleanup := setupTestServer(t)
	t.Cleanup(cleanup)
	srv.linkPreviewFetch = mock
	return srv, token
}

func TestLinkPreviewAuthAndSSRF(t *testing.T) {
	srv, token := newTestLinkPreviewServer(t, func(ctx context.Context, target string, headers map[string]string, maxBytes int64, followRedirects bool) lpHTTPResult {
		t.Fatalf("unexpected outbound fetch to %s", target)
		return lpHTTPResult{}
	})
	h := srv.Handler()

	// Unauthenticated -> 401
	req := httptest.NewRequest(http.MethodPost, "/v1/link-preview", strings.NewReader(`{"url":"https://example.com"}`))
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without auth, got %d", rec.Code)
	}

	// SSRF URLs -> 400
	for _, bad := range []string{
		"http://127.0.0.1:8766/health",
		"http://localhost/admin",
		"http://169.254.169.254/latest/meta-data/",
		"http://10.0.0.1/internal",
		"http://metadata.google.internal/computeMetadata/v1/",
		"file:///etc/passwd",
		"javascript:alert(1)",
	} {
		body, _ := json.Marshal(linkPreviewRequest{URL: bad})
		r := httptest.NewRequest(http.MethodPost, "/v1/link-preview", bytes.NewReader(body))
		r.Header.Set("Authorization", "Bearer "+token)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("expected 400 for blocked URL %q, got %d", bad, w.Code)
		}
	}
}

func TestLinkPreviewYouTubeOEmbedAndImageUpgrade(t *testing.T) {
	fakeJpeg := append([]byte{0xFF, 0xD8, 0xFF, 0xE0}, bytes.Repeat([]byte{0x42}, 128)...)
	var requestedHiRes bool
	srv, token := newTestLinkPreviewServer(t, func(ctx context.Context, target string, headers map[string]string, maxBytes int64, followRedirects bool) lpHTTPResult {
		u, _ := url.Parse(target)
		switch {
		case strings.Contains(target, "youtube.com/oembed"):
			return lpHTTPResult{
				OK:          true,
				StatusCode:  200,
				FinalURL:    u,
				ContentType: "application/json",
				Body:        []byte(`{"title":"How YAOP Works","author_name":"YAOP Channel","thumbnail_url":"https://i.ytimg.com/vi/B7fm6sCRJOo/hqdefault.jpg"}`),
			}
		case strings.HasSuffix(target, "/maxresdefault.jpg"):
			requestedHiRes = true
			return lpHTTPResult{
				OK:          true,
				StatusCode:  200,
				FinalURL:    u,
				ContentType: "image/jpeg",
				Body:        fakeJpeg,
			}
		default:
			t.Fatalf("unexpected fetch: %s", target)
			return lpHTTPResult{}
		}
	})

	body, _ := json.Marshal(linkPreviewRequest{
		URL:          "https://youtu.be/B7fm6sCRJOo?si=Bl8rwzPXYF67r_-r",
		IncludeImage: true,
	})
	req := httptest.NewRequest(http.MethodPost, "/v1/link-preview", bytes.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+token)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var out linkPreviewResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if out.Title != "How YAOP Works" || out.Description != "YAOP Channel" || out.SiteName != "YouTube" || out.Category != "video" || !out.HasVideo {
		t.Fatalf("unexpected YouTube preview: %+v", out)
	}
	if !requestedHiRes {
		t.Fatalf("expected hqdefault.jpg -> maxresdefault.jpg upgrade")
	}
	decoded, err := base64.StdEncoding.DecodeString(out.ImageBase64)
	if err != nil || !bytes.Equal(decoded, fakeJpeg) || out.ImageMIME != "image/jpeg" {
		t.Fatalf("expected base64 JPEG image, got mime=%q len=%d", out.ImageMIME, len(decoded))
	}
}

func TestLinkPreviewPlatforms(t *testing.T) {
	srv, token := newTestLinkPreviewServer(t, func(ctx context.Context, target string, headers map[string]string, maxBytes int64, followRedirects bool) lpHTTPResult {
		u, _ := url.Parse(target)
		switch {
		case strings.Contains(target, "api.vxtwitter.com"):
			return lpHTTPResult{
				OK:         true,
				StatusCode: 200,
				FinalURL:   u,
				Body:       []byte(`{"text":"Local-first PKM is awesome","user_name":"Alice","user_screen_name":"alice","mediaURLs":["https://pbs.twimg.com/media/abc.jpg"]}`),
			}
		case strings.Contains(target, "instagram.com"):
			return lpHTTPResult{
				OK:         true,
				StatusCode: 200,
				FinalURL:   u,
				Body:       []byte(`<meta property="og:title" content="Desk Setup • Instagram photos and videos"><meta property="og:description" content='1,200 likes, 45 comments - studio on Nov 1: "Minimal workspace tour` + "\n" + `Second line"'><meta property="og:image" content="https://cdn.instagram.com/pic.jpg">`),
			}
		case strings.Contains(target, "example.org/article"):
			return lpHTTPResult{
				OK:         true,
				StatusCode: 200,
				FinalURL:   u,
				Body:       []byte(`<html><head><meta property="og:title" content="Deep Dive &amp; Notes"><meta property="og:description" content="A thorough article on SQLite"><meta property="og:type" content="article"><meta property="og:image" content="/img/hero.png"></head></html>`),
			}
		default:
			return lpHTTPResult{}
		}
	})

	call := func(raw string) linkPreviewResponse {
		b, _ := json.Marshal(linkPreviewRequest{URL: raw})
		req := httptest.NewRequest(http.MethodPost, "/v1/link-preview", bytes.NewReader(b))
		req.Header.Set("Authorization", "Bearer "+token)
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("url %s: expected 200, got %d", raw, rec.Code)
		}
		var out linkPreviewResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatalf("decode: %v", err)
		}
		return out
	}

	tw := call("https://x.com/alice/status/123456789")
	if tw.SiteName != "X (Twitter)" || tw.Category != "social_post" || !strings.Contains(tw.Description, "Local-first") {
		t.Fatalf("unexpected twitter preview: %+v", tw)
	}

	ig := call("https://www.instagram.com/reel/ABC123/")
	if ig.SiteName != "Instagram" || ig.Title != "Minimal workspace tour" || ig.Category != "video" || !ig.HasVideo {
		t.Fatalf("unexpected instagram preview: %+v", ig)
	}

	gen := call("https://example.org/article")
	if gen.Title != "Deep Dive & Notes" || gen.ImageURL != "https://example.org/img/hero.png" || gen.Category != "article" {
		t.Fatalf("unexpected generic preview: %+v", gen)
	}
}

func TestLinkPreviewMarksGuessesAsFallback(t *testing.T) {
	srv, token := newTestLinkPreviewServer(t, func(ctx context.Context, target string, headers map[string]string, maxBytes int64, followRedirects bool) lpHTTPResult {
		if strings.HasSuffix(target, ".jpg") {
			t.Fatalf("a fallback must not download a cover: %s", target)
		}
		return lpHTTPResult{OK: false, StatusCode: 429}
	})
	for _, raw := range []string{"https://www.youtube.com/live/e3giVLN3Yb4", "https://example.com/post"} {
		body, _ := json.Marshal(linkPreviewRequest{URL: raw, IncludeImage: true})
		req := httptest.NewRequest(http.MethodPost, "/v1/link-preview", bytes.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+token)
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		var out linkPreviewResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatalf("decode response: %v", err)
		}
		if !out.Fallback || out.ImageBase64 != "" {
			t.Fatalf("%s: expected a fallback without image, got %+v", raw, out)
		}
	}
}

func TestLinkPreviewLocalWebOnly(t *testing.T) {
	srv, _ := newTestLinkPreviewServer(t, func(ctx context.Context, target string, headers map[string]string, maxBytes int64, followRedirects bool) lpHTTPResult {
		return lpHTTPResult{
			OK:          true,
			StatusCode:  200,
			ContentType: "text/html",
			Body:        []byte(`<title>Local Preview Works</title>`),
		}
	})
	srv.SetWebRoot(t.TempDir())
	h := srv.Handler()

	// Direct localhost + private/loopback peer -> allowed without Bearer when -serve-web is active
	req := httptest.NewRequest(http.MethodPost, "http://localhost:8765/v1/link-preview", strings.NewReader(`{"url":"https://example.com"}`))
	req.RemoteAddr = "172.18.0.1:54321"
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 on direct local web preview, got %d (%s)", rec.Code, rec.Body.String())
	}

	// Proxied request (X-Forwarded-For) -> still requires Bearer (401)
	reqProxied := httptest.NewRequest(http.MethodPost, "http://localhost:8765/v1/link-preview", strings.NewReader(`{"url":"https://example.com"}`))
	reqProxied.RemoteAddr = "127.0.0.1:54321"
	reqProxied.Header.Set("X-Forwarded-For", "203.0.113.10")
	recProxied := httptest.NewRecorder()
	h.ServeHTTP(recProxied, reqProxied)
	if recProxied.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 when X-Forwarded-For is set, got %d", recProxied.Code)
	}

	// Non-localhost Host -> still requires Bearer (401)
	reqPublic := httptest.NewRequest(http.MethodPost, "https://yaop.example.com/v1/link-preview", strings.NewReader(`{"url":"https://example.com"}`))
	reqPublic.RemoteAddr = "172.18.0.1:54321"
	recPublic := httptest.NewRecorder()
	h.ServeHTTP(recPublic, reqPublic)
	if recPublic.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 on non-localhost host, got %d", recPublic.Code)
	}
}

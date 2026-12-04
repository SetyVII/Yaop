package api

import (
	"context"
	"encoding/base64"
	"net/http"
	"net/url"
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

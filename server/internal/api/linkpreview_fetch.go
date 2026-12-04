package api

import (
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"
)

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

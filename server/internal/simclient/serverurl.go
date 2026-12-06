package simclient

import (
	"net"
	"net/url"
	"strings"
)

// ServerURLOk is spec/sync.md §Server URL: https for any host, plain http only for a host on
// the person's own network (loopback, private and CGNAT ranges, local names). Hostnames are
// judged by their text, never resolved.
func ServerURLOk(raw string) bool {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Hostname() == "" {
		return false
	}
	switch strings.ToLower(u.Scheme) {
	case "https":
		return true
	case "http":
		return isOwnNetworkHost(u.Hostname())
	}
	return false
}

var ownNetworkCIDRs = func() []*net.IPNet {
	var nets []*net.IPNet
	for _, c := range []string{
		"127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16",
		"100.64.0.0/10", "::1/128", "fc00::/7", "fe80::/10",
	} {
		_, n, _ := net.ParseCIDR(c)
		nets = append(nets, n)
	}
	return nets
}()

func isOwnNetworkHost(host string) bool {
	if ip := net.ParseIP(host); ip != nil {
		for _, n := range ownNetworkCIDRs {
			if n.Contains(ip) {
				return true
			}
		}
		return false
	}
	h := strings.TrimSuffix(strings.ToLower(host), ".")
	if h == "localhost" || !strings.Contains(h, ".") {
		return true
	}
	for _, suffix := range []string{".local", ".lan", ".internal", ".home.arpa"} {
		if strings.HasSuffix(h, suffix) {
			return true
		}
	}
	return false
}

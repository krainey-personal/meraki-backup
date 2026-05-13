# Meraki Backup Tool

A browser-only, one-shot tool to download a JSON backup of Meraki network
configuration. Inspired by Cisco's
[gve-sw/meraki-config-manager](https://github.com/gve-sw/meraki-config-manager),
but reworked as a static web app with a stateless proxy so it can be hosted
publicly without holding anyone's API key.

## Security model

- The user pastes their Meraki API key into a password field in the browser.
- The key lives only in JavaScript closure memory. It is **never** written to
  `localStorage`, `sessionStorage`, cookies, URLs, or any persistent store.
- The browser sends each API request to `/api/meraki/*` — a Cloudflare Pages
  Function that pass-throughs to `https://api.meraki.com/api/v1/*` with the
  user's key attached as `X-Cisco-Meraki-API-Key`.
- The proxy does not log request headers, request bodies, or response
  bodies. Cloudflare Pages Functions do not log these by default.
- Reload the page and the key is gone.

## What gets backed up

For each selected network (only the sections supported by the network's
product mix are requested):

- MX L3 firewall rules
- MX L7 firewall rules
- MX 1:1 NAT rules
- MX content filtering
- MX VLANs
- AMP / malware settings
- Wireless settings
- Wireless SSIDs
- Switch port schedules
- Switch ACLs

The result is downloaded as a single JSON file:
`meraki-backup-<org-slug>-<timestamp>.json`.

## Local development

This is a static site with Cloudflare Pages Functions. To run locally,
install Wrangler and run:

```sh
npm install -g wrangler
wrangler pages dev .
```

Then open the printed URL.

## Deploy to Cloudflare Pages

1. Push this repo to GitHub.
2. In the Cloudflare dashboard: **Workers & Pages** → **Create application** →
   **Pages** → **Connect to Git**.
3. Pick this repo. For build settings:
   - Framework preset: **None**
   - Build command: *(leave blank)*
   - Build output directory: `/`
4. Deploy. Cloudflare will assign a `*.pages.dev` URL.

## Project layout

```
.
├── index.html                       # UI
├── app.js                           # Client-side logic
├── style.css                        # Styles
├── functions/
│   └── api/
│       └── meraki/
│           └── [[path]].js          # Pass-through proxy (Pages Function)
└── README.md
```

## License

MIT.

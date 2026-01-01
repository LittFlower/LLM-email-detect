# Test Email Corpus for `myproject`

This folder provides hand-crafted `.eml` samples to exercise the phishing detection pipeline in `myproject`. They are grouped by expected classification to help you validate feature extraction (URLs, IPs, homoglyphs, attachments), scoring, and UI rendering.

## Structure

- `phishing/` — clearly malicious or highly suspicious messages.
- `borderline/` — gray-area promotions/logistics with mixed signals (should surface medium risk).
- `benign/` — routine business/newsletter content (should surface low risk).

## Included Samples

### phishing
- `hr_payroll_update.eml` — payroll urgency + credential harvest link + tracking pixel.
- `invoice_overdue_attachment.eml` — overdue notice with ZIP attachment placeholder + payment link.
- `mfa_reset_homoglyph.eml` — MFA reset using homoglyph domain (`microsοft-secure.com`) + tracking.

### borderline
- `promo_giftcard_offer.eml` — gift card promotion, tracking pixel, CTA link; not overtly malicious.
- `shipping_update_iplink.eml` — delivery confirmation using raw IP link + pixel; could be phishing or misconfigured.

### benign
- `team_meeting_minutes.eml` — internal meeting minutes with links to intranet/VC.
- `newsletter_tech_digest.eml` — opt-in tech newsletter with unsubscribe/preferences links.

## How to Use (backend)

1) Start backend (from `myproject/backend`): `npm run dev` (or `npm start` after build).
2) Upload a sample (replace `<file>`):
   ```/dev/null/commands.sh#L1-2
   curl -F "file=@test/phishing/hr_payroll_update.eml" http://localhost:3000/api/upload
   ```
3) Analyze last upload:
   ```/dev/null/commands.sh#L1-2
   curl http://localhost:3000/api/analyze
   ```
4) Check UI by running frontend and using the upload form.

## Notes

- Samples include multipart/alternative, HTML tracking pixels, ZIP attachment placeholder (base64 stub), homoglyph domains, IP links, and urgent language cues to trigger multiple detectors.
- Do **not** send these emails; use only in local/offline testing.
- Adjust or extend with more variants (e.g., QR phishing, OAuth consent scams, S/MIME-signed lures) as needed.
# Card Cutter Tool

100% client-side eAadhaar card cutter that runs completely in your browser (zero server uploads, zero database).

## Features
- **Password-Protected PDF Support:** Auto-capitalizes password input (e.g. `HARS2005`) and unlocks eAadhaar PDFs locally using MuPDF WASM.
- **Pure Vector PDF Quality:** Preserves original PDF vector text, Hindi fonts, and QR codes using `pdf-lib` (`embedPage`) with crisp borders and dotted fold lines.
- **3 Main Actions:**
  - **Print A4** — Places Front + Back side-by-side at the top of an A4 page (85.6 × 54 mm lamination pouch size, 4 mm gap + vertical dotted fold line), leaving the rest of the sheet reusable.
  - **Print 4×6** — Places Front upright on top and Back rotated 180° below (4 mm gap + horizontal dotted fold line) for clean folding.
  - **Download** — Export A4 PDF, 4×6 PDF, Card Area Only PDF, Front/Back PDFs, or 300 DPI Front/Back PNGs.
- **Start Over / New PDF** button to reset and process the next card.

## Development & Netlify Deploy
```bash
npm install
npm run dev
```
Build for production (Netlify uses `netlify.toml` automatically):
```bash
npm run build
```

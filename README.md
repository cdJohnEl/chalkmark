# Chalkmark

**You can't uncut a dress.** Chalkmark shows you an alteration on your own body before anyone picks up the scissors.

Photograph something you already own, drag a chalk line where you'd cut it, pick a dye, and see the altered garment on yourself next to the garment as it is now. Then save a cut card with the measurements for your tailor.

![Before and after on the same person: the long pale dress on the left, the shortened indigo dress on the right](docs/mirror.png)

![The cutting table: a dress with chalk lines across the sleeves and hem](docs/table.png)

## Why

WRAP found the average UK adult owns 118 pieces of clothing and hasn't worn 26% of them for at least a year. Poor fit is one of the main reasons ([Circular Online, 2022](https://www.circularonline.co.uk/?p=57037)). Many could be rescued with a shorter hem or a dye bath, but a cut is permanent and hard to picture.

## How it uses the Clothsy AI try-on API

The API needs a picture of a garment. The garment here doesn't exist yet, so Chalkmark makes that picture from your chalk lines, and the try-on turns it into an answer about your body.

1. **Find the garment** in your photo (in the browser, no AI): fits the surface colour across the photo to allow for uneven light, then trims the shadow.
2. **Cut it** along your stroke. Lines that stop short are carried on to the edge. The offcut is measured from the chalk line at its widest and scaled from the one length you type in.
3. **Dye it** by multiplying light, so dye only ever darkens. If a dye won't show on your cloth, the app says so.
4. **Fit it.** Two try-ons run side by side through `clothsy-ai`: the garment now, and after. The title sent with each ("Knee-length short-sleeved indigo dress") is written from your cuts, because Clothsy uses it for placement.
5. **Compare** with a slider, then save the cut card.

```
browser: photo → find → cut → dye → JPEG ─┐
                                          ├→ /api/fit → images.upload ×2 → tryons.create
browser: your photo (resized) ────────────┘
browser ← /api/fit/:id (poll) ← tryons.retrieve
```

The API key stays on the server. Repeat fittings of the same photo and garment are reused in the browser, so they don't spend a credit. Chalkmark stores no photos itself; Clothsy keeps uploads for up to 35 days.

## Run it

Node 22 or later.

```sh
npm install
cp .env.example .env.local   # add your Clothsy key
npm run dev
```

Without a key you can still chalk, dye and save cut cards. To work on the fitting screens without one, run `node scripts/stand-in.mjs` and set `CLOTHSY_API_KEY=anything` and `CLOTHSY_BASE_URL=http://localhost:4010/api/v1`. The stand-in only pastes the garment over the photo, and the app labels its pictures as stand-ins.

`npm test` checks the cutting, measuring and dyeing.

## Limits

- Lay the garment flat on something plain in a different colour, sleeves apart.
- Measurements come from a photo. Allow a couple of centimetres, and pin before you cut.
- Side cuts show in the fitting only when the garment could still be worn. Chalkmark works out how much is left around the hips or chest and warns you when it's too narrow. The try-on would draw it fuller than you cut it.

## Credits

The sample dress and sample model are AI-generated images; the model is not a real person. Fonts: Schibsted Grotesk and Gaegu (SIL Open Font License).

## License

[MIT](LICENSE)

# Studio Anju Web Clipper

A browser extension for Chrome and Edge (Manifest V3). On a realestate.com.au or domain.com.au listing the designer is viewing, Clip This Listing sends the listing's photos and floor plans to a project's Site Photos instead (see below). On a product page, the toolbar button opens a panel showing what it found on the page: name, price, pictures, description, sizes and links to specification sheets. The designer checks it, picks the supplier and sends it to the Studio Anju catalogue, and optionally onto a project item as an option.

There is no build step. The extension is plain JavaScript modules and is loaded straight from this folder.

## Load It in a Browser

1. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge).
2. Turn on Developer Mode.
3. Choose Load Unpacked and pick this `extension` folder (or the unzipped download from Catalogue, Web Clipper).
4. Pin the Web Clipper, open it and choose Connect. A tab opens on Studio Anju, connects this browser and closes. For local work, open Connect by Pasting a Key, set the address to `http://localhost:3000`, then choose Connect.

## Package It

From the repository root:

```
pnpm clipper:build
```

This checks the manifest and every script, copies the logos from `public/brand`, and writes `public/downloads/studio-anju-web-clipper.zip`, which the Settings page offers as a download. The zip is committed, and a unit test fails when it is out of date, so run the build after any change in this folder.

## How It Works

- `popup.html`, `popup.css`, `popup.js`: the panel.
- `lib/collect.js`: the one function that runs inside the page. It only reads, and only when the toolbar button is clicked (the `activeTab` permission). The extension has no access to any site until then.
- `lib/collect.js` also has `collectListing`, which runs on a listing page, again only on click and only reading what the browser already loaded.
- `lib/listing.js`: turns what was collected on a listing into its address, beds, baths, car spaces, land size, photos and floor plans. Pure functions, covered by `tests/listings-clip.test.ts`.
- `lib/extract.js`: turns what was collected into a product. Pure functions, covered by `tests/clipper.test.ts` in the platform.
- `lib/api.js`: requests to the platform's `/api/clipper/*` routes with the personal token as a bearer token. No cookies are sent.
- `background.js`: one click Connect (below), and the right click menu for highlighted text (Use as Finish, Lead Time, Dimensions, Material, Product Code). The text is kept per page for the browser session and filled in when the panel next opens.

## One Click Connect

`externally_connectable` lets only `https://app.studioanju.com.au` and `http://localhost:3000` send the extension messages, and `background.js` checks the sender's address again. The popup's Connect button opens `/catalogue/clipper/connect?extension=<id>`. That page makes a connection key for this browser (named from the user agent, such as Chrome on Mac) and sends it with `chrome.runtime.sendMessage`. The extension checks it with `/api/clipper/session`, keeps it with the page's address, and closes the tab. Pasting a key by hand stays as a fallback.

The manifest carries a public `key`, so the hand loaded copy always has the id `ecjfkdgnknnkljdnhdbaanefdadnlpfh` (`PACKAGED_EXTENSION_ID` in `lib/clipper/connect.ts`). A store listing gets its own id: set `NEXT_PUBLIC_CLIPPER_EXTENSION_ID` to it. When the link's id is not the expected one, the Connect page asks for a click before it sends a key.

## Permissions

- `activeTab` and `scripting`: read the open page when the button is clicked.
- `storage`: keep the studio address and connection key on this computer, and drafts for the session.
- `contextMenus`: the right click menu.

No host permissions are requested up front. The platform allows the extension's origin by CORS.

`optional_host_permissions` names only the listing picture servers (`*.reastatic.net`, `*.domainstatic.com.au`, `*.domain.com.au`). The browser asks the designer for them the first time they send a listing, so the panel can download the photos the designer is viewing. Each photo is fetched in the designer's browser and sent to `/api/clipper/listing/[listingId]/file`. Studio Anju's servers never visit either listing site. Both sites prohibit automated scraping, so nothing here browses, crawls or works around their protections.

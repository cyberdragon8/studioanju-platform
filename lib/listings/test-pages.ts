// Made-up listing pages written by hand for the tests. They copy the shape of a realestate.com.au and a
// domain.com.au listing (structured data, a gallery in the page's data, icon labels) with invented addresses,
// people and picture addresses. No real page was fetched or saved.

export const reaListingUrl = "https://www.realestate.com.au/property-house-nsw-exampleton-140000001";
export const domainListingUrl = "https://www.domain.com.au/12-sample-street-exampleton-nsw-2999-2019876543";

const reaPicture = (hash: string) => `https:\\u002F\\u002Fi2.au.reastatic.net\\u002F{size}\\u002F${hash}\\u002Fimage.jpg`;

export const reaListingPage = `<!doctype html>
<html><head>
<title>7 Pretend Parade, Exampleton, NSW 2999 - House for Sale - realestate.com.au</title>
<meta property="og:title" content="7 Pretend Parade, Exampleton, NSW 2999 - House for Sale">
<meta property="og:image" content="https://i2.au.reastatic.net/800x600-resize,extend/aaaa1111/image.jpg">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"SingleFamilyResidence","name":"7 Pretend Parade","address":{"@type":"PostalAddress","streetAddress":"7 Pretend Parade","addressLocality":"Exampleton","addressRegion":"NSW","postalCode":"2999"},"numberOfRooms":4}</script>
<script>window.ArgonautExchange={"listing":{"id":"140000001","media":{"images":[{"templatedUrl":"${reaPicture("aaaa1111")}","caption":""},{"templatedUrl":"${reaPicture("bbbb2222")}"},{"templatedUrl":"${reaPicture("cccc3333")}"}],"floorplans":[{"templatedUrl":"${reaPicture("ffff9999")}"}]},"agency":{"logo":{"templatedUrl":"https:\\u002F\\u002Fi2.au.reastatic.net\\u002F{size}\\u002Fdddd4444\\u002Fmain-logo.png"}},"similar":[{"mainImage":"https:\\u002F\\u002Fi2.au.reastatic.net\\u002F{size}\\u002Feeee5555\\u002Fimage.jpg"}]}};</script>
</head><body>
<h1>7 Pretend Parade, Exampleton</h1>
<ul><li><span aria-label="4 bedrooms">4</span></li><li><span aria-label="2 bathrooms">2</span></li><li><span aria-label="2 car spaces">2</span></li></ul>
<img src="https://i2.au.reastatic.net/1600x1200-resize,extend/bbbb2222/image.jpg" alt="Kitchen">
<img src="https://i2.au.reastatic.net/340x64-resize,extend/dddd4444/main-logo.png" alt="Pretend Realty">
<p>Land size 650 m² (approx). A light filled family home close to schools.</p>
</body></html>`;

const domainPicture = (n: number) => `https://rimh2.domainstatic.com.au/abcDEF${n}=/fit-in/1920x1080/filters:format(jpeg):quality(80)/2019876543_${n}_1_240101_101010-w1920-h1280`;

export const domainListingPage = `<!doctype html>
<html><head>
<title>12 Sample Street, Exampleton NSW 2999 | Domain</title>
<meta property="og:title" content="12 Sample Street, Exampleton NSW 2999">
<meta property="og:image" content="https://rimh2.domainstatic.com.au/abcDEF1=/fit-in/800x600/2019876543_1_1_240101_101010-w800-h600">
<script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"componentProps":{"listingId":2019876543,"gallery":{"slides":[{"thumbnail":"${domainPicture(1).replace("1920x1080", "200x150").replace("-w1920-h1280", "-w200-h133")}","images":{"original":{"url":"${domainPicture(1)}"}}},{"images":{"original":{"url":"${domainPicture(2)}"}}},{"images":{"original":{"url":"${domainPicture(3)}"}}},{"images":{"original":{"url":"${domainPicture(4)}"}}}]},"floorplans":[{"url":"https://rimh2.domainstatic.com.au/abcFP=/fit-in/1920x1080/2019876543_fp1_240101"}],"agents":[{"name":"Alex Example","photo":"https://rimh2.domainstatic.com.au/agentXYZ=/fit-in/100x100/agent-photo-123"}]}}}}</script>
</head><body>
<h1>12 Sample Street, Exampleton NSW 2999</h1>
<div data-testid="property-features"><span>3 Beds</span><span>2 Baths</span><span>1 Parking</span><span>0.12 ha</span></div>
<p>Land area: 1,200 sqm. Renovated cottage on a quiet street.</p>
</body></html>`;

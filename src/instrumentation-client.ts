// Next.js runs this before the app starts in the browser.

// An open dialog adds a <style> element, so that the page behind it does not scroll. The package `get-nonce`
// inside Radix looks for the nonce under this name. It has to be the one of the loaded document: pages that
// people go to from there come with another one, which the browser would refuse.
Object.assign(globalThis, { __webpack_nonce__: document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce });

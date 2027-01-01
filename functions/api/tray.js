// Use a separate entry point so opening another emailed link in the same
// browser tab always navigates away from the previous confirmation page.
export { openTray as onRequestGet } from './review.js';

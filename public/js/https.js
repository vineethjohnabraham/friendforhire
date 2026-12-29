// Visitors who arrive on http:// are moved to the secure https:// address straight away.
// (Runs before anything else on the page; local testing on localhost is left alone.)
if (location.protocol === 'http:' && /(^|\.)friendforhire\.in$/i.test(location.hostname)) {
  location.replace(`https://friendforhire.in${location.pathname}${location.search}${location.hash}`);
}

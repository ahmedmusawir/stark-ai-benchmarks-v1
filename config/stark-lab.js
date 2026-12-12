// Server only. Shared by Next startup and the Workbench request policy.
// Next 16 reports the explicit listener address here. A wildcard/default
// bind reports "localhost", so require the numeric loopback address.
function labMode() {
  if (process.env.STARK_LAB_MODE !== 'true') return false;
  if (process.env.NODE_ENV !== 'development') {
    throw new Error('STARK_LAB_MODE is restricted to local development.');
  }
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.__NEXT_PRIVATE_ORIGIN || '')) {
    throw new Error('LAB MODE requires an explicit loopback listener. Use npm run dev.');
  }
  return true;
}

module.exports = { labMode };

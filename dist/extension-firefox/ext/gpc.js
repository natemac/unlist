/* Unlist – exposes the Global Privacy Control flag to pages (the Sec-GPC header is added separately). */
try { Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true, configurable: true, enumerable: true }); } catch (e) {}

// The page's side of the panels made by script graphs: the Welcome room (wr.), the Dance floor panel (dl.), Video
// Walls (fvpv.) and Room Styles (fvps.). Their clicks are also sent to this page, which never made those elements, so
// it gets a stand-in for each instead of an error.
(function () {
  const PREFIXES = ['wr.', 'dl.', 'fvpv.', 'fvps.'];
  function register() {
    const scene = window.BS && BS.BanterScene && BS.BanterScene.GetInstance && BS.BanterScene.GetInstance();
    const handler = scene && (scene.getUIMessageHandler ? scene.getUIMessageHandler() : scene.uiMessageHandler);
    if (!handler || !handler.elements || handler._vsRegistered) return;
    handler._vsRegistered = true;
    const get = handler.elements.get.bind(handler.elements);
    handler.elements.get = id => {
      let element = get(id);
      if (!element && typeof id === 'string' && PREFIXES.some(p => id.startsWith(p))) {
        element = { id, DispatchEvent() {} };
        handler.elements.set(id, element);
      }
      return element;
    };
  }
  register();
  window.addEventListener('bs-loaded', register);
  document.addEventListener('DOMContentLoaded', register);
})();

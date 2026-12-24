// Runs once the BS SDK is on the page. The SDK can arrive after this script does, so checking
// window.isBanter once at the top could miss it. In a normal web browser it never arrives and nothing runs.
(() => {
  let started = false;
  let dioramascene;

  function start() {
    if (started) return;
    started = true;
    // create a reference to the banter scene
    dioramascene = BS.BanterScene.GetInstance();
    // Sent straight away: guest access is only used while the space loads.
    loadSettings();
    somerandomStartCrap();
  };

  async function somerandomStartCrap() {
    while (!dioramascene.unityLoaded) { await new Promise(resolve => setTimeout(resolve, 500)); }
    console.log("SCRIPT: Unity-Loaded");
    setTimeout(landingPlatform, 1000);
  };

  function loadSettings() {
    console.log("SCRIPT setSceneSettings Loading...");
    // SetSettings - Set settings for the current space like spawn position, portals, guest access etc.
    const settings = new BS.SceneSettings();
    settings.EnableTeleport = true;
    settings.EnableForceGrab = false;
    settings.EnableSpiderMan = true;
    settings.EnablePortals = true;
    settings.EnableGuests = true;
    // settings.EnableQuaternionPose = false;
    // settings.EnableControllerExtras = false;
    // settings.EnableFriendPositionJoin = false;
    // settings.EnableDefaultTextures = true;
    // settings.EnableAvatars = true;
    settings.MaxOccupancy = 50;
    settings.RefreshRate = 72;
    settings.ClippingPlane = new BS.Vector2(0.05, 1000);
    // No SpawnPoint: people arrive at the Welcome room's spawn, whose radius keeps them apart.
    dioramascene.SetSettings(settings);
    console.log("SCRIPT finish setting settings for scene");
  };

  async function landingPlatform() {
    const platformObject = new BS.GameObject("landingPlane");
    await platformObject.AddComponent(new BS.BanterGeometry(BS.GeometryType.BoxGeometry));
    await platformObject.AddComponent(new BS.BoxCollider(false));
    await platformObject.AddComponent(new BS.BanterMaterial("Unlit/DiffuseTransparent", "",  new BS.Vector4(0,0,0,0.5)));
    const plane20transform = await platformObject.AddComponent(new BS.Transform());

    plane20transform.localPosition = new BS.Vector3(0,-20,0);
    plane20transform.localScale = new BS.Vector3(20,0.05,20);
    console.log("SCRIPT landing platform added");
  }

  if (window.BS) start(); else window.addEventListener("bs-loaded", start, { once: true });
})();

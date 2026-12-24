// Потолочное освещение Токарного цеха: сетка SpotLight-источников под
// потолком с видимыми лампами. Между конусами ламп пол
// остаётся тёмным: общий HemisphereLight сцены приглушается на время
// загрузки этажа и восстанавливается при выгрузке.
const WORKSHOP_AMBIENT_REDUCE = .3;
let ceilingLampResources;

function addCeilingLights(kit, scene) {
  const lights = [];
  // Сетка 3×4 вдали от офиса (z ≈ 30+), y ≈ 7 — под потолком цеха.
  // Широкий конус (.85) захватывает большую площадь, лучи перекрываются.
  const lamps = [];
  for (const x of [-16, 0, 16]) {
    for (const z of [-20, -7, 7, 20]) lamps.push([x, z]);
  }
  if (!ceilingLampResources) {
    const stemGeo = new THREE.CylinderGeometry(.02, .02, .5, 6);
    const bulbGeo = new THREE.SphereGeometry(.14, 12, 10);
    const stemMat = new THREE.MeshBasicMaterial({ color: 0x2a3440 });
    const bulbMat = new THREE.MeshStandardMaterial({ color: 0x0d1420, emissive: 0xd8fff2, emissiveIntensity: 2.2 });
    retainGpuResources(stemGeo, bulbGeo, stemMat, bulbMat);
    ceilingLampResources = { stemGeo, bulbGeo, stemMat, bulbMat };
  }
  const { stemGeo, bulbGeo, stemMat, bulbMat } = ceilingLampResources;
  const stems = new THREE.InstancedMesh(stemGeo, stemMat, lamps.length);
  const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, lamps.length);
  const matrix = new THREE.Matrix4();
  let index = 0;
  for (const [x, z] of lamps) {
    const light = new THREE.SpotLight(0xd8fff2, 3.4, 30, .9, .5, 1);
    light.position.set(x, 7.05, z);
    light.target.position.set(x, 0, z);
    // Контактные тени роботов рисуются общей градиентной геометрией.
    light.castShadow = false;
    kit.root.add(light);
    kit.root.add(light.target);
    // Видимая лампа: стебель под потолком + светящаяся колба.
    stems.setMatrixAt(index, matrix.makeTranslation(x, 7.3, z));
    bulbs.setMatrixAt(index++, matrix.makeTranslation(x, 7.0, z));
    lights.push(light);
  }
  stems.instanceMatrix.needsUpdate = bulbs.instanceMatrix.needsUpdate = true;
  kit.root.add(stems, bulbs);
  // Приглушаем полусферический свет сцены, чтобы зоны вне конусов ламп темнели.
  const hemis = scene && scene.children.find(o => o.isHemisphereLight);
  const prevHemi = hemis ? hemis.intensity : null;
  if (hemis) hemis.intensity *= WORKSHOP_AMBIENT_REDUCE;
  kit.workshopLights = {
    restore() {
      if (hemis && prevHemi !== null) hemis.intensity = prevHemi;
      for (const light of lights) {
        kit.root.remove(light);
        kit.root.remove(light.target);
        light.dispose();
      }
    },
  };
}
// A fixed accent above each interactable machine, never removed during use.
function addStationSpotlight(kit, color, x, z) {
  const tint = new THREE.Color(color).lerp(new THREE.Color(0xffffff), .45);
  const light = new THREE.SpotLight(tint, 3.2, 20, 1.15, .4, 1);
  light.position.set(x, 7.05, z + 1.5);
  light.target.position.set(x, 1.6, z);
  light.castShadow = false;
  kit.root.add(light, light.target);
  kit.tube(0x2a3440, x, 7.36, z + 1.5, .1, .52, .1);
  kit.ball(tint.getHex(), x, 7.05, z + 1.5, .38, .25, .38, true);
  return light;
}

# Asset Provenance & Optimization Inventory

## 1. Velora / Alpine Collection 01 (`public/Models/`)
All 21 models extracted from `Velora_Alpine_Assets.zip` (0 errors, 0 warnings in Khronos validator):
- `Vela_GT.glb`, `Road_Straight.glb`, `Road_PosX.glb`, `Road_NegX.glb`, `Chalet.glb`, `Guardrail.glb`, `Fence.glb`, `Delineator.glb`, `Streetlamp.glb`, `Cone.glb`, `Chevron_Left.glb`, `Chevron_Right.glb`, `Speed_50.glb`, `Boulder_01.glb`, `Boulder_02.glb`, `Boulder_03.glb`, `Spruce.glb`, `Fir.glb`, `Young_Pine.glb`, `Autumn_Maple.glb`, `Grass.glb`.

## 2. User-Provided Extra Models (Optimized with `@gltf-transform/cli` + Meshoptimizer + 1K WebP)
- `Mercedes_C63_DTM.glb` (`0.97 MB`, optimized from `2017_mercedes-benz_c_63_amg_dtm.glb` `3.79 MB`): Drivable 2017 Mercedes-Benz C63 AMG DTM with separate wheels, tyres, brake rotors, calipers, steering wheel, and emissive lights.
- `Road_Roller.glb` (`1.06 MB`, optimized from `road_roller.glb` `24.57 MB`): Drivable Kodiak Heavy Roller.
- `Road_Roller_ARP35.glb` (`2.37 MB`, optimized from `road_roller_arp_35.glb` `32.89 MB`): Drivable ARP-35 Tandem Roller & roadside workzone prop.
- `Alpine_Rocks.glb` (`1.96 MB`, optimized from `rocks.glb` `52.41 MB`): Canyon cliff rock outcrops.
- `Alpine_Villa.glb` (`2.86 MB`, optimized from `models/home/scene.gltf` `26.29 MB`): Architectural mountain villa with concrete/brick/stucco/wood PBR maps.
- `LowPoly_Forest.glb` (`724 KB`, optimized from `low_poly_tree_scene_free.glb` `53.85 MB`): Distant alpine grove clusters.
- `Avenue_Road.glb` (`428 KB`, optimized from `road__avenue__street.glb` `14.78 MB`) & `Russian_Roads.glb` (`3.70 MB`, optimized from `large_modular_pack_of_russian_roads.glb` `27.47 MB`).

## 3. Extracted & Procedural Textures (`public/Textures/`)
- `public/Textures/snow/`: Resized 1024px `snow_road_albedo.jpg` & `snow_road_roughness.jpg` from `snow_road_raw_scan_freebie.zip`.
- Runtime procedural PBR asphalt, avenue boulevard, cobble stone, dual-scale terrain micro-detail, and contact shadow textures generated in `src/rendering/ProceduralTextures.ts`.

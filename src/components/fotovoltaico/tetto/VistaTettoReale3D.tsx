import {superficieSolar} from "./superficieSolar";
import type { DisegnoCommercialeFv } from "../../../../supabase/functions/_shared/fvDisegnoCommerciale";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { triangoliFaccia, pianoDellaFaccia, dot, sub, dalDisegnoAlMondo, type P3, type PannelloReale, type SelezioneReale, type InquadraturaReale } from "./tettoReale";
import { useRilievo, proiettaUV, verticiOrto } from "./RilievoContext";
import { dettagliFacciata, aspettoTettoFv, azimutVistaTettoFv } from "../../../../supabase/functions/_shared/fvAspettoTetto";
import { textureCoperturaFv, distanzaCameraTettoFv } from "./materialiTetto3d";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
const vec = (p: P3) => new THREE.Vector3(p.x, p.z, -p.y);
export type VicinoNelMondo = { id: string; tipo: "albero" | "edificio"; x: number; y: number; giro: number; larghezza: number; profondita: number; altezza: number };
export function VistaReale({ industriale = false, pannelli, ids, faldaId, alto, foto, ostacoli, selezione, onSelezione, inquadratura, invalidi = [], onPunto, puntiTracciati = [], areaPosa, vicini, sud, onVerso }: {
    /** Quale direzione del mondo (x est, y nord) sta in alto sullo schermo, a ogni giro della vista. */
    onVerso?: (su: { x: number; y: number }) => void;
    pannelli: PannelloReale[];
    ids: string[];
    faldaId: string;
    alto: boolean;
    foto: boolean;
    ostacoli: Array<{
        id: string;
        vertici: P3[];
        altezza?: number;
    }>;
    /** Alberi e palazzi segnati nelle ombre, e da che parte sta il sud. */
    vicini?: VicinoNelMondo[];
    sud?: { x: number; y: number } | null;
    selezione: SelezioneReale;
    onSelezione: (s: SelezioneReale) => void;
    inquadratura: InquadraturaReale;
    invalidi?: string[];
    onPunto?: (p: P3) => void;
    puntiTracciati?: P3[];
    industriale?: boolean;
    areaPosa?: DisegnoCommercialeFv;
}) {
  const tr = useT();
    const { edificio, orto, modello } = useRilievo();
    const host = useRef<HTMLDivElement>(null), [errore, setErrore] = useState(false);
    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    useEffect(() => () => { rendererRef.current?.dispose(); rendererRef.current?.domElement.remove(); rendererRef.current = null; }, []);
    const posaCamera = useRef<{
        pos: THREE.Vector3;
        target: THREE.Vector3;
        alto: boolean;
        versione: number;
        volume: string;
    } | null>(null);
    useEffect(() => {
        if (!host.current)
            return;
        const nodo = host.current;
        let renderer: THREE.WebGLRenderer;
        try {
            renderer = rendererRef.current ?? new THREE.WebGLRenderer({ antialias: true, alpha: false });
            rendererRef.current = renderer;
        }
        catch {
            queueMicrotask(() => setErrore(true));
            return;
        }
        renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = .95;
        renderer.domElement.setAttribute("aria-label", edificio.attributi.origine === "satellite" ? tr("Vista 3D delle falde tracciate sulla mappa, ruotabile e ingrandibile") : tr("Modello 3D reale del tetto, ruotabile e ingrandibile"));
        renderer.domElement.setAttribute("role", "img");
        if (renderer.domElement.parentElement !== nodo)
            nodo.appendChild(renderer.domElement);
        const scena = new THREE.Scene();
        scena.background = new THREE.Color("#eef1f1");
        const aspetto = aspettoTettoFv(areaPosa?.schema3d?.copertura, industriale || !!edificio.attributi.schemaIndustriale);
        const tegole = textureCoperturaFv(aspetto.tipo);
        for (const t of [tegole.map, tegole.bumpMap]) t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        scena.add(new THREE.HemisphereLight(0xffffff, 0x96968b, 1.25));
        const sole = new THREE.DirectionalLight(0xfff5e5, 1.65);
        sole.position.set(-14, 24, 12);
        sole.castShadow = true;
        sole.shadow.mapSize.set(2048, 2048);
        Object.assign(sole.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20 });
        sole.shadow.bias = -.0001;
        sole.shadow.normalBias = .015;
        scena.add(sole);
        const geometrie: THREE.BufferGeometry[] = [], materiali: THREE.Material[] = [], cliccabili: THREE.Object3D[] = [];
        let distrutto = false;
        const texture = orto ? new THREE.TextureLoader().load(orto.url, () => { if (!distrutto)
            render(); }) : null;
        if (texture) {
            texture.colorSpace = THREE.SRGBColorSpace;
            texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        }
        const superficie = foto && orto && !modello ? superficieSolar(areaPosa?.mappa,areaPosa?.schema3d?.altezza) : null;
        const facciate: THREE.Texture[] = [];
        if(superficie && orto){
            const geo=new THREE.BufferGeometry().setFromPoints(superficie.punti.map(vec));
            // Evita di stirare la foto zenitale sui salti verticali del DSM.
            const piani:number[]=[],pareti:number[]=[];
            for(let i=0;i<superficie.indici.length;i+=3){
                const a=superficie.indici[i],b=superficie.indici[i+1],c=superficie.indici[i+2];
                const z0=superficie.punti[a].z,z1=superficie.punti[b].z,z2=superficie.punti[c].z;
                (Math.max(z0,z1,z2)-Math.min(z0,z1,z2)>1?pareti:piani).push(a,b,c);
            }
            geo.setIndex(piani.concat(pareti));
            geo.addGroup(0,piani.length,0);
            geo.addGroup(piani.length,pareti.length,1);
            geo.setAttribute("uv",new THREE.Float32BufferAttribute(superficie.punti.flatMap(p=>{const uv=proiettaUV(orto,p);return [uv.u,uv.v]}),2));
            const mat=new THREE.MeshBasicMaterial({map:texture,side:THREE.DoubleSide});
            const muro=new THREE.MeshBasicMaterial({color:"#aba59a",side:THREE.DoubleSide});
            geometrie.push(geo);materiali.push(mat,muro);
            scena.add(new THREE.Mesh(geo,[mat,muro]));
        }
        for (const f of edificio.facce) {
            if(superficie && f.tipo==="WallSurface")continue;
            const piano = pianoDellaFaccia(f);
            const tris = triangoliFaccia(f), geo = new THREE.BufferGeometry().setFromPoints(tris.map(vec));
            geo.computeVertexNormals();
            geo.setAttribute("uv", new THREE.Float32BufferAttribute(tris.flatMap(p => { const delta = sub(p, piano.origine); const q = foto && orto ? proiettaUV(orto, p) : { u: dot(delta, piano.u), v: dot(delta, piano.v) }; return [q.u, q.v]; }), 2));
            geometrie.push(geo);
            const tetto = f.tipo === "RoofSurface", usaFoto = foto && !!texture && tetto;
            const mat = new THREE.MeshStandardMaterial({ map: tetto ? usaFoto ? texture : tegole.map : null, bumpMap: tetto && !usaFoto ? tegole.bumpMap : null, bumpScale: .018, color: tetto ? "#ffffff" : aspetto.parete, roughness: tetto ? .87 : .98, metalness: tetto && aspetto.tipo === "lamiera" ? .18 : 0, side: THREE.DoubleSide, transparent: !!modello, opacity: modello ? .08 : 1, depthWrite: !modello });
            materiali.push(mat);
            if (!modello && f.tipo === "WallSurface" && f.anelli[0].length === 4 &&
                (edificio.attributi.schemaPreventivo || edificio.attributi.paretiIllustrative || edificio.attributi.schemaIndustriale)) {
                const [a,b,c,d] = f.anelli[0], dx=b.x-a.x, dy=b.y-a.y;
                const l=Math.hypot(dx,dy), h=Math.min(c.z,d.z);
                const parti=dettagliFacciata(l,h,industriale || !!edificio.attributi.schemaIndustriale);
                if (parti.length) {
                    const canvas=document.createElement("canvas");
                    const altezza=Math.max(c.z,d.z);
                    canvas.width=Math.min(1024,Math.ceil(l*48));
                    canvas.height=Math.min(1024,Math.ceil(altezza*48));
                    const ctx=canvas.getContext("2d")!;
                    ctx.fillStyle=industriale ? "#dce2e5" : aspetto.parete;
                    ctx.fillRect(0,0,canvas.width,canvas.height);
                    ctx.scale(canvas.width/l,canvas.height/altezza);
                    for (const r of parti) {
                        ctx.fillStyle=r.colore;
                        ctx.fillRect(r.x,altezza-r.z-r.a,r.w,r.a);
                    }
                    geo.setAttribute("uv",new THREE.Float32BufferAttribute(tris.flatMap(p=>[
                        ((p.x-a.x)*dx+(p.y-a.y)*dy)/(l*l),p.z/altezza
                    ]),2));
                    mat.map=new THREE.CanvasTexture(canvas);
                    mat.map.colorSpace=THREE.SRGBColorSpace;
                    mat.color.set("#ffffff");
                    facciate.push(mat.map);
                }
            }
            const mesh = new THREE.Mesh(geo, mat);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            scena.add(mesh);
            cliccabili.push(mesh);
            const edges = new THREE.EdgesGeometry(geo, 25);
            geometrie.push(edges);
            const lineMat = new THREE.LineBasicMaterial({ color: "#514c44", transparent: true, opacity: .24 });
            materiali.push(lineMat);
            scena.add(new THREE.LineSegments(edges, lineMat));
        }
        if (areaPosa)
            for (const f of areaPosa.falde) {
                const punti = f.punti.map(p => vec(dalDisegnoAlMondo(edificio, f.id, p, .07))), geo = new THREE.BufferGeometry().setFromPoints(punti), mat = new THREE.LineBasicMaterial({ color: f.id === faldaId && selezione ? "#fb923c" : "#b4c2b3", transparent: true, opacity: selezione ? .7 : .25 });
                geometrie.push(geo);
                materiali.push(mat);
                scena.add(new THREE.LineLoop(geo, mat));
            }
        if (modello) {
            scena.add(modello);
            modello.traverse(o => { if (o instanceof THREE.Mesh)
                cliccabili.push(o); });
        }
        for (const p of puntiTracciati) {
            const geo = new THREE.SphereGeometry(.1, 10, 8), mat = new THREE.MeshBasicMaterial({ color: "#f97316" });
            geometrie.push(geo);
            materiali.push(mat);
            const m = new THREE.Mesh(geo, mat);
            m.position.copy(vec(p));
            scena.add(m);
        }
        const texturePannelli = document.createElement("canvas");
        texturePannelli.width = 128;
        texturePannelli.height = 256;
        const ctx = texturePannelli.getContext("2d");
        if (ctx) {
            ctx.fillStyle = aspetto.pannello;
            ctx.fillRect(0, 0, 128, 256);
            ctx.strokeStyle = aspetto.cornice;
            ctx.lineWidth = 3;
            ctx.strokeRect(1, 1, 126, 254);
            ctx.strokeStyle = "#3c5263";
            ctx.lineWidth = .75;
            for (let i = 1; i < 6; i++) {
                ctx.beginPath();
                ctx.moveTo(i * 128 / 6, 3);
                ctx.lineTo(i * 128 / 6, 253);
                ctx.stroke();
            }
            for (let i = 1; i < 12; i++) {
                ctx.beginPath();
                ctx.moveTo(3, i * 256 / 12);
                ctx.lineTo(125, i * 256 / 12);
                ctx.stroke();
            }
        }
        const celleTexture = new THREE.CanvasTexture(texturePannelli);
        celleTexture.colorSpace = THREE.SRGBColorSpace;
        celleTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        const corpiGeo = new THREE.BoxGeometry(1, 1, 1);
        const corniceMat = new THREE.MeshStandardMaterial({ color: "#64717b", metalness: .55, roughness: .5 });
        const corpiMat = new THREE.MeshPhysicalMaterial({ map: celleTexture, color: 0xffffff, metalness: 0, roughness: .62, specularIntensity: .22, clearcoat: .15, clearcoatRoughness: .6 });
        geometrie.push(corpiGeo);
        materiali.push(corpiMat, corniceMat);
        const corpi = new THREE.InstancedMesh(corpiGeo, [corniceMat, corniceMat, corpiMat, corniceMat, corniceMat, corniceMat], pannelli.length), matrice = new THREE.Matrix4(), colore = new THREE.Color();
        corpi.castShadow = true;
        corpi.receiveShadow = true;
        const rack: THREE.Vector3[] = [];
        for (const [indice, p] of pannelli.entries()) {
            const u = vec(p.piano.u), n = vec(p.piano.n), v = vec(p.piano.v).negate();
            matrice.makeBasis(u, n, v);
            matrice.scale(new THREE.Vector3(p.larghezza, .035, p.lunghezza));
            matrice.setPosition(vec(p.centro));
            corpi.setMatrixAt(indice, matrice);
            corpi.setColorAt(indice, colore.set(invalidi.includes(ids[indice]) ? "#b93e3e" : selezione?.tipo === "pannello" && selezione.id === ids[indice] ? "#f5a35d" : "#ffffff"));
            // Supporti illustrativi sotto i moduli inclinati, senza dimensionamento strutturale.
            if (Math.abs(p.piano.n.z) < .999 && edificio.facce.every(f => f.tipo !== "RoofSurface" || (f.pendenza ?? 0) < 1))
                for (const k of [0, 1, 2, 3]) {
                    const top = vec(p.vertici[k]), base = top.clone();
                    base.y = Math.min(...p.vertici.map(v => v.z)) - .14;
                    rack.push(top, base);
                }
        }
        corpi.instanceMatrix.needsUpdate = true;
        corpi.computeBoundingSphere();
        scena.add(corpi);
        cliccabili.push(corpi);
        if (rack.length) {
            const g = new THREE.BufferGeometry().setFromPoints(rack), m = new THREE.LineBasicMaterial({ color: "#66747b" });
            geometrie.push(g);
            materiali.push(m);
            scena.add(new THREE.LineSegments(g, m));
        }
        for (const o of ostacoli) {
            const punti = o.vertici.map(vec), alto = o.altezza ?? 0;
            // Con un'altezza l'ostacolo è un volume vero, col piano in cima orizzontale come un camino.
            const cima = punti.map((p) => new THREE.Vector3(p.x, Math.max(...punti.map((q) => q.y)) + alto, p.z));
            const facce = alto > 0
                ? [cima[0], cima[1], cima[2], cima[0], cima[2], cima[3], ...[0, 1, 2, 3].flatMap((i) => { const j = (i + 1) % 4; return [punti[i], punti[j], cima[j], punti[i], cima[j], cima[i]]; })]
                : [punti[0], punti[1], punti[2], punti[0], punti[2], punti[3]];
            const geo = new THREE.BufferGeometry().setFromPoints(facce);
            geo.computeVertexNormals();
            geometrie.push(geo);
            const colore = selezione?.tipo === "ostacolo" && selezione.id === o.id ? "#facc15" : alto > 0 ? "#b98a68" : "#fb923c";
            const mat = alto > 0 ? new THREE.MeshStandardMaterial({ color: colore, roughness: .9, side: THREE.DoubleSide })
                : new THREE.MeshBasicMaterial({ color: colore, transparent: true, opacity: .85, side: THREE.DoubleSide });
            materiali.push(mat);
            const mesh = new THREE.Mesh(geo, mat);
            mesh.castShadow = alto > 0;
            mesh.userData.selezione = { tipo: "ostacolo", id: o.id };
            scena.add(mesh);
            cliccabili.push(mesh);
        }
        for (const v of vicini ?? []) {
            const pezzo = (geo: THREE.BufferGeometry, color: string, y: number) => {
                // Trasparenti: davanti alla casa non devono coprire i pannelli. L'ombra resta piena.
                const mat = new THREE.MeshStandardMaterial({ color, roughness: .95, transparent: true, opacity: .45, depthWrite: false }), mesh = new THREE.Mesh(geo, mat);
                geometrie.push(geo);
                materiali.push(mat);
                mesh.position.set(v.x, y, -v.y);
                mesh.rotation.y = v.giro;
                mesh.castShadow = mesh.receiveShadow = true;
                scena.add(mesh);
                return mesh;
            };
            if (v.tipo === "edificio") pezzo(new THREE.BoxGeometry(v.larghezza, v.altezza, v.profondita), "#cfc8ba", v.altezza / 2);
            else {
                pezzo(new THREE.CylinderGeometry(v.larghezza * .05, v.larghezza * .07, v.altezza * .5, 8), "#7b5b41", v.altezza * .25);
                pezzo(new THREE.SphereGeometry(.5, 18, 12), "#5f8a58", v.altezza * .62).scale.set(v.larghezza, v.altezza * .76, v.larghezza);
            }
        }
        const bordo = orto ? verticiOrto(orto) : [{ x: -50, y: 50, z: 0 }, { x: 50, y: 50, z: 0 }, { x: 50, y: -50, z: 0 }, { x: -50, y: -50, z: 0 }];
        const terrenoGeo = new THREE.BufferGeometry().setFromPoints([bordo[0], bordo[1], bordo[2], bordo[0], bordo[2], bordo[3]].map(p => vec({ ...p, z: -.04 })));
        terrenoGeo.setAttribute("uv", new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0], 2));
        terrenoGeo.computeVertexNormals();
        const terrenoMat = new THREE.MeshStandardMaterial({ map: foto ? texture : null, color: foto && texture ? "#ffffff" : "#dce1d8", roughness: 1, side: THREE.DoubleSide });
        geometrie.push(terrenoGeo);
        materiali.push(terrenoMat);
        const terreno = new THREE.Mesh(terrenoGeo, terrenoMat);
        terreno.receiveShadow = true;
        if(!superficie)scena.add(terreno);
        const contesto = new THREE.Box3();
        if (modello)
            contesto.setFromObject(modello);
        for (const f of edificio.facce)
            for (const p of f.anelli.flat())
                contesto.expandByPoint(vec(p));
        if (contesto.isEmpty())
            contesto.setFromPoints(bordo.map(vec));
        const centro = contesto.getCenter(new THREE.Vector3()), raggio = Math.max(12, contesto.getSize(new THREE.Vector3()).length() * .8);
        const volume = [...contesto.min.toArray(), ...contesto.max.toArray()].map(n => n.toFixed(2)).join(",");
        const portata = Math.min(90, Math.max(raggio, ...(vicini ?? []).map((v) => Math.hypot(v.x - centro.x, -v.y - centro.z) + Math.max(v.larghezza, v.altezza))));
        Object.assign(sole.shadow.camera, { left: -portata, right: portata, top: portata, bottom: -portata, far: portata * 8 });
        sole.shadow.camera.updateProjectionMatrix();
        // Quando si sa dov'è il sud, la luce viene da lì, a mezzogiorno di mezza stagione.
        sole.position.copy(centro).add(sud ? new THREE.Vector3(sud.x * portata * 2, portata * 2, -sud.y * portata * 2) : new THREE.Vector3(-raggio, raggio * 2, raggio));
        sole.target.position.copy(centro);
        scena.add(sole.target);
        const camera = new THREE.PerspectiveCamera(36, Math.max(.1, nodo.clientWidth / nodo.clientHeight), .05, 10000);
        const az = azimutVistaTettoFv(edificio.facce.filter(f => f.tipo === "RoofSurface").map(f => ({ id: f.id, azimut: f.azimut, pendenza: f.pendenza, area: new THREE.Box3().setFromPoints(f.anelli.flat().map(vec)).getSize(new THREE.Vector3()).lengthSq() })), areaPosa?.pannelli ?? []) * Math.PI / 180;
        const direzione = alto ? new THREE.Vector3(0, 1, .00001) : new THREE.Vector3(Math.sin(az), foto && !industriale && (areaPosa?.falde.length ?? 0)>2 ? 1.65 : .9, -Math.cos(az)).normalize();
        let daInquadrare: THREE.Box3 | null = null;
        // Alberi e palazzi entrano nell'inquadratura finché la casa resta leggibile: quelli lontani la rimpicciolirebbero.
        const tutto = contesto.clone();
        for (const v of inquadratura.faldaId ? [] : vicini ?? []) {
            const m = Math.hypot(v.larghezza, v.profondita) / 2, terra = contesto.min.y;
            tutto.expandByPoint(new THREE.Vector3(v.x - m, terra, -v.y - m)).expandByPoint(new THREE.Vector3(v.x + m, terra + v.altezza, -v.y + m));
        }
        const inquadra = () => {
            const intera = distanzaCameraTettoFv(tutto, direzione, camera.fov, camera.aspect), massima = distanzaCameraTettoFv(contesto, direzione, camera.fov, camera.aspect) * 2.2;
            return { mira: centro.clone().lerp(tutto.getCenter(new THREE.Vector3()), Math.min(1, (massima / intera) ** 2)), distanza: Math.min(intera, massima) };
        };
        const { mira, distanza } = inquadra();
        camera.position.copy(mira).addScaledVector(direzione, distanza);
        const controls = new OrbitControls(camera, renderer.domElement);
        controls.target.copy(mira);
        controls.maxPolarAngle = Math.PI / 2 - .03;
        controls.minDistance = 4;
        controls.maxDistance = Math.max(65, raggio * 6, distanza * 2);
        controls.enableDamping = false;
        if (posaCamera.current?.alto === alto && posaCamera.current.versione === inquadratura.versione && posaCamera.current.volume === volume) {
            camera.position.copy(posaCamera.current.pos);
            controls.target.copy(posaCamera.current.target);
        }
        else if (inquadratura.faldaId) {
            const f = edificio.facce.find(f => f.id === inquadratura.faldaId);
            if (f) {
                const box = new THREE.Box3().setFromPoints(f.anelli[0].map(vec)), centro = box.getCenter(new THREE.Vector3());
                daInquadrare = box;
                controls.target.copy(centro);
                camera.position.copy(centro).addScaledVector(direzione, distanzaCameraTettoFv(box, direzione, camera.fov, camera.aspect));
            }
        }
        controls.update();
        const raycaster = new THREE.Raycaster(), mouse = new THREE.Vector2();
        let premuto: {
            x: number;
            y: number;
        } | null = null;
        const down = (e: PointerEvent) => { premuto = e.button === 0 ? { x: e.clientX, y: e.clientY } : null; };
        const up = (e: PointerEvent) => { if (!premuto || Math.hypot(e.clientX - premuto.x, e.clientY - premuto.y) > 5) {
            premuto = null;
            return;
        } premuto = null; const b = renderer.domElement.getBoundingClientRect(); mouse.set((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2); raycaster.setFromCamera(mouse, camera); const primo = raycaster.intersectObjects(cliccabili, false)[0]; if (onPunto && primo) {
            onPunto({ x: primo.point.x, y: -primo.point.z, z: primo.point.y });
        }
        else
            onSelezione(primo?.object === corpi && primo.instanceId !== undefined ? { tipo: "pannello", id: ids[primo.instanceId] } : primo?.object.userData.selezione ?? null); };
        renderer.domElement.addEventListener("pointerdown", down);
        renderer.domElement.addEventListener("pointerup", up);
        const render = () => { renderer.render(scena, camera); const su = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1); onVerso?.({ x: su.x, y: -su.z }); };
        let cameraManuale = !!(posaCamera.current?.alto === alto && posaCamera.current.versione === inquadratura.versione && posaCamera.current.volume === volume);
        const manuale = () => { cameraManuale = true; };
        controls.addEventListener("start", manuale);
        const resize = () => { const w = nodo.clientWidth, h = nodo.clientHeight; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); if (!cameraManuale) { if (daInquadrare) camera.position.copy(controls.target).addScaledVector(direzione, distanzaCameraTettoFv(daInquadrare, direzione, camera.fov, camera.aspect)); else { const q = inquadra(); controls.target.copy(q.mira); camera.position.copy(q.mira).addScaledVector(direzione, q.distanza); } controls.update(); } render(); };
        controls.addEventListener("change", render);
        const observer = new ResizeObserver(resize);
        observer.observe(nodo);
        resize();
        return () => { distrutto = true; posaCamera.current = { pos: camera.position.clone(), target: controls.target.clone(), alto, versione: inquadratura.versione, volume }; renderer.domElement.removeEventListener("pointerdown", down); renderer.domElement.removeEventListener("pointerup", up); if (modello)
            scena.remove(modello); facciate.forEach(t=>t.dispose()); texture?.dispose(); corpi.dispose(); celleTexture.dispose(); tegole.map.dispose(); tegole.bumpMap.dispose(); sole.dispose(); observer.disconnect(); controls.dispose(); geometrie.forEach(g => g.dispose()); materiali.forEach(m => m.dispose()); };
    }, [pannelli, ids, faldaId, alto, foto, ostacoli, selezione, onSelezione, inquadratura, invalidi, edificio, orto, modello, onPunto, puntiTracciati, areaPosa, industriale, vicini, sud, onVerso]);
    return <div className="relative w-full overflow-hidden rounded-xl bg-slate-100" style={{ height: "var(--fv-vista-height, clamp(370px, 50vh, 540px))" }} ref={host}>{errore && <p role="alert" className="p-5 text-sm">{tr("WebGL non disponibile in questo browser. Puoi comunque confrontare l’ortofoto e i dati delle falde.")}</p>}</div>;
}

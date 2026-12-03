"use client";
/* Dépôt Crouzil d'Ayguesvives en 3D, d'après le plan Excel « plan crouzils V2 » (1 case = 1 m).
   Unité : 1 = 1 mètre. x vers l'est, z vers le sud (la route est au sud), origine à l'angle nord-ouest de DEP.
   Bâtiments : DEP (stockage de masse), D01 (fûts, réception masse, bureau télévente, salle café),
   cour (patio des fûts), zone des quais, D02 (soft, bières, cafés), D03 (vins, sirops), D04 (alcool).
   Le décor vient du modèle Blender (model.tsx) ; zones, camions, personnel et étiquettes viennent des données. */
import {
  Canvas,
  useFrame,
  useThree,
  type ThreeEvent,
} from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { DepotStaff, DepotSummary, DepotVehicle, ZoneId } from "./summary";
import { avatarOf, HAIR_COLORS, SKINS, TEAM_SHIRT } from "@/lib/domain/avatar";
import { ZONE_META } from "./overview";
import { DepotModel } from "./model";
import { PLAN_OBSTACLES } from "./plan-obstacles";
import DepotActivity from "./activity";

export type Selection =
  | { type: "zone"; id: ZoneId }
  | { type: "vehicle"; id: string }
  | { type: "staff"; id: string }
  | null;

type Zone = {
  id: ZoneId;
  x: number;
  z: number;
  w: number;
  d: number;
  color: string;
  pinY: number;
};
/* Emprise au sol de chaque zone (m), d'après le plan V2 */
export const ZONES: Zone[] = [
  { id: "vide", x: 0, z: 0, w: 71, d: 27, color: "#e2d9cf", pinY: 11 }, // DEP : stockage de masse
  { id: "futs", x: 71, z: 0, w: 25, d: 29, color: "#d9e2d2", pinY: 11 }, // D01 : racks à fûts
  { id: "verres", x: 71, z: 29, w: 17, d: 16, color: "#cfd9de", pinY: 7 }, // D01 : réception masse
  { id: "patio", x: 96, z: 0, w: 15, d: 29, color: "#a9a6a1", pinY: 8 }, // cour
  { id: "depose", x: 88, z: 29, w: 23, d: 21, color: "#d8cfe0", pinY: 9 }, // zone des quais : consolidation
  { id: "quais", x: 88, z: 50, w: 23, d: 12, color: "#c9bfb3", pinY: 7 }, // 4 portes de quai au sud
  { id: "cafe", x: 71, z: 45, w: 8, d: 5, color: "#b9b3ad", pinY: 6 },
  { id: "bureau", x: 79, z: 45, w: 9, d: 5, color: "#9a958f", pinY: 6 },
  { id: "soft", x: 111, z: 0, w: 30, d: 41, color: "#ece4cf", pinY: 13 }, // D02
  { id: "vins", x: 141, z: 0, w: 21, d: 35, color: "#d9e1e8", pinY: 13 }, // D03 nord
  { id: "sirop", x: 141, z: 35, w: 21, d: 15, color: "#dde5ec", pinY: 9 }, // D03 sud
  { id: "alcool", x: 141, z: 50, w: 21, d: 16, color: "#e4dcea", pinY: 8 }, // D04
  { id: "parking", x: 112, z: 42, w: 29, d: 13, color: "#bdb2a5", pinY: 5 },
];
const zoneOf = (id: ZoneId) => ZONES.find((z) => z.id === id)!;
const center = (id: ZoneId) => {
  const z = zoneOf(id);
  return new THREE.Vector3(z.x + z.w / 2, 0, z.z + z.d / 2);
};
const STATE_COLOR = { ok: "#2f9e5b", warn: "#e08a1e", bad: "#d6333a" };
/* Emplacements des véhicules, cabine au sud (arrière contre le bâtiment) :
   les 4 portes de quai au sud de la zone des quais, puis le stationnement au sud de D02 */
const SPOTS: [number, number, number][] = [
  ...[92.5, 97.5, 102.5, 107.5].map((x): [number, number, number] => [x, 56.4, -Math.PI / 2]),
  ...[114.5, 119.3, 124.1, 128.9, 133.7, 138.5].map((x): [number, number, number] => [x, 47.5, -Math.PI / 2]),
];

function useDark() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const el = document.documentElement;
    const f = () => setDark(el.classList.contains("dark"));
    f();
    const mo = new MutationObserver(f);
    mo.observe(el, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);
  return dark;
}

export function Mat({
  c,
  ...rest
}: { c: string } & Partial<THREE.MeshStandardMaterialParameters>) {
  return <meshStandardMaterial color={c} roughness={0.85} {...rest} />;
}

export function Box({
  s,
  p,
  c,
  cast = true,
  ...rest
}: {
  s: [number, number, number];
  p: [number, number, number];
  c: string;
  cast?: boolean;
} & Partial<THREE.MeshStandardMaterialParameters>) {
  return (
    <mesh position={p} castShadow={cast} receiveShadow>
      <boxGeometry args={s} />
      <Mat c={c} {...rest} />
    </mesh>
  );
}

export function Truck({
  v,
  spot,
  selected,
  onSelect,
}: {
  v: DepotVehicle;
  spot: [number, number, number];
  selected: boolean;
  onSelect?: (e: ThreeEvent<MouseEvent>) => void;
}) {
  const small = /vl|utilitaire|fourgon/i.test(v.kind + v.name);
  const L = small ? 3.4 : 6.2,
    cabL = small ? 1.2 : 1.6,
    H = small ? 1.7 : 2.4;
  const col = STATE_COLOR[v.state];
  const halo = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (halo.current)
      (halo.current.material as THREE.MeshBasicMaterial).opacity = selected
        ? 0.5
        : v.state === "bad"
          ? 0.22 + Math.sin(clock.elapsedTime * 3) * 0.12
          : 0.2;
  });
  return (
    <group
      position={[spot[0], 0, spot[1]]}
      rotation={[0, spot[2], 0]}
      scale={1.45}
      onClick={onSelect}
    >
      <mesh position={[-cabL / 2, H / 2 + 0.45, 0]} castShadow>
        <boxGeometry args={[L - cabL, H, 1.9]} />
        <Mat c="#f6f4f1" />
      </mesh>
      <mesh position={[(L - cabL) / 2, H * 0.36 + 0.45, 0]} castShadow>
        <boxGeometry args={[cabL, H * 0.72, 1.9]} />
        <Mat c="#f6f4f1" />
      </mesh>
      <mesh position={[L / 2 + 0.01, H * 0.52 + 0.45, 0]}>
        <boxGeometry args={[0.06, H * 0.28, 1.6]} />
        <Mat c="#2c3440" roughness={0.2} />
      </mesh>
      <mesh position={[-cabL / 2, H * 0.82 + 0.45, 0]}>
        <boxGeometry args={[L - cabL + 0.02, 0.28, 1.92]} />
        <Mat c={col} />
      </mesh>
      <mesh
        position={[-cabL / 2 + (L - cabL) / 2 - 0.6, H * 0.45 + 0.45, 0]}
        rotation={[Math.PI / 2, 0, 0]}
      >
        <cylinderGeometry args={[0.42, 0.42, 1.94, 24]} />
        <Mat c="#ce0013" />
      </mesh>
      {[
        [L / 2 - 0.7, 0.95],
        [L / 2 - 0.7, -0.95],
        [-L / 2 + 0.9, 0.95],
        [-L / 2 + 0.9, -0.95],
      ].map(([x, z], i) => (
        <mesh
          key={i}
          position={[x, 0.42, z]}
          rotation={[Math.PI / 2, 0, 0]}
          castShadow
        >
          <cylinderGeometry args={[0.42, 0.42, 0.3, 14]} />
          <Mat c="#26221f" />
        </mesh>
      ))}
      <mesh ref={halo} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]}>
        <circleGeometry args={[L * 0.62, 32]} />
        <meshBasicMaterial
          color={col}
          transparent
          opacity={0.2}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}

/* Où se tiennent les gens dans chaque zone (allées, devant les postes…) */
const STAND: Partial<Record<ZoneId, [number, number, number, number]>> = {
  soft: [113, 37.5, 135, 39.5], // allée transversale sud de D02 (rampe)
  vins: [143, 32.5, 160, 34.5], // allée transversale de D03
  sirop: [143, 46.5, 160, 48.2],
  alcool: [143, 51.5, 160, 53.2],
  quais: [89.5, 48.3, 109.5, 49.4], // derrière les portes de quai
  parking: [113, 53.5, 140, 54.6],
  bureau: [79.8, 48.6, 81.8, 49.5],
  cafe: [72.5, 45.9, 77.5, 46.5],
  depose: [89.5, 47.2, 109.5, 47.8],
  futs: [72.5, 26.8, 94, 29.5], // allée transversale au pied des racks à fûts
  patio: [98.5, 14.5, 108.5, 18], // passage central de la cour
  verres: [81.5, 42.3, 87.5, 44],
  vide: [3, 22, 68, 25.5], // allée de circulation au sud de DEP
};
export function standingSpots(staff: DepotStaff[]) {
  const out = new Map<string, [number, number, number]>();
  const byZone = new Map<ZoneId, DepotStaff[]>();
  staff
    .filter((s) => s.present)
    .forEach((s) => byZone.set(s.zone, [...(byZone.get(s.zone) || []), s]));
  byZone.forEach((list, zid) => {
    const z = zoneOf(zid);
    const [x0, z0, x1, z1] = STAND[zid] || [
      z.x + 2,
      z.z + z.d - 4,
      z.x + z.w - 2,
      z.z + z.d - 2,
    ];
    list.forEach((s, i) => {
      const t = list.length === 1 ? 0.5 : i / (list.length - 1);
      const jitter = ((s.id.charCodeAt(0) + s.id.charCodeAt(1)) % 7) / 7;
      out.set(s.id, [
        x0 + (x1 - x0) * t,
        z0 + (z1 - z0) * jitter,
        (jitter - 0.5) * 2.4,
      ]);
    });
  });
  return out;
}

/* Un collaborateur : silhouette aux couleurs de son avatar et de son équipe */
function Person({
  s,
  at,
  selected,
  onSelect,
}: {
  s: DepotStaff;
  at: [number, number, number];
  selected: boolean;
  onSelect?: (e: ThreeEvent<MouseEvent>) => void;
}) {
  const g = useRef<THREE.Group>(null);
  const a = avatarOf({ name: s.name, avatar: s.avatar });
  const skin = SKINS[a.skin] || SKINS[0],
    hair = HAIR_COLORS[a.hairColor] || HAIR_COLORS[0],
    shirt = TEAM_SHIRT[s.team];
  const phase = (s.id.charCodeAt(2) % 10) / 10;
  useFrame(({ clock }) => {
    if (!g.current) return;
    const t = clock.elapsedTime + phase * 6;
    g.current.rotation.y = at[2] + Math.sin(t * 0.4) * 0.6;
    g.current.position.y = Math.abs(Math.sin(t * 1.6)) * 0.04;
  });
  return (
    <group position={[at[0], 0, at[1]]} onClick={onSelect}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.06, 0]}>
        <circleGeometry args={[selected ? 1.2 : 0.85, 24]} />
        <meshBasicMaterial
          color={selected ? "#ce0013" : shirt}
          transparent
          opacity={selected ? 0.55 : 0.28}
          depthWrite={false}
        />
      </mesh>
      <group ref={g} scale={1.15}>
        <mesh position={[-0.13, 0.42, 0]} castShadow>
          <boxGeometry args={[0.2, 0.84, 0.24]} />
          <Mat c="#2d3340" />
        </mesh>
        <mesh position={[0.13, 0.42, 0]} castShadow>
          <boxGeometry args={[0.2, 0.84, 0.24]} />
          <Mat c="#2d3340" />
        </mesh>
        <mesh position={[0, 1.12, 0]} castShadow>
          <capsuleGeometry args={[0.27, 0.45, 4, 12]} />
          <Mat c={shirt} />
        </mesh>
        <mesh position={[0, 1.66, 0]} castShadow>
          <sphereGeometry args={[0.2, 16, 12]} />
          <Mat c={skin} />
        </mesh>
        {a.hair !== 3 && a.hair !== 9 && a.hair !== 16 && (
          <mesh
            position={[0, 1.72, -0.02]}
            scale={a.hair === 7 ? [1.45, 1.35, 1.45] : a.hair === 15 ? [1.2, 1.25, 1.2] : [1, a.hair === 1 || a.hair === 6 || a.hair === 10 || a.hair === 12 || a.hair === 14 ? 1.15 : 0.8, 1]}
          >
            <sphereGeometry
              args={[0.215, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2]}
            />
            <Mat c={a.hair === 5 ? "#ce0013" : hair} />
          </mesh>
        )}
        {/* cheveux longs, carré et tresses : dans le dos */}
        {(a.hair === 1 || a.hair === 6 || a.hair === 10 || a.hair === 12 || a.hair === 14 || a.hair === 15) && (
          <mesh position={[0, a.hair === 6 ? 1.6 : 1.46, -0.1]}>
            <boxGeometry args={[0.38, a.hair === 6 ? 0.22 : 0.5, 0.14]} />
            <Mat c={hair} />
          </mesh>
        )}
        {a.hair === 2 && (
          <mesh position={[0, 1.9, -0.1]}>
            <sphereGeometry args={[0.09, 12, 8]} />
            <Mat c={hair} />
          </mesh>
        )}
        {a.hair === 8 && (
          <mesh position={[0, 1.62, -0.24]} rotation={[0.5, 0, 0]}>
            <capsuleGeometry args={[0.05, 0.22, 4, 8]} />
            <Mat c={hair} />
          </mesh>
        )}
        {a.beard && (
          <mesh position={[0, 1.58, 0.1]} scale={[1, 0.7, 0.6]}>
            <sphereGeometry args={[0.17, 12, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2]} />
            <Mat c={hair} />
          </mesh>
        )}
        {/* gilet haute visibilité pour les chauffeurs et préparateurs */}
        {(s.team === "chauf" || s.team === "prep") && (
          <mesh position={[0, 1.15, 0]}>
            <capsuleGeometry args={[0.285, 0.3, 4, 12]} />
            <Mat
              c="#d7f03c"
              emissive="#b8d41f"
              emissiveIntensity={0.15}
              transparent
              opacity={0.92}
            />
          </mesh>
        )}
      </group>
    </group>
  );
}

/* Étiquettes de zone : des boutons HTML posés sur le canevas, déplacés à chaque image */
type PinRefs = React.MutableRefObject<Map<ZoneId, HTMLButtonElement>>;
function PinProjector({ refs }: { refs: PinRefs }) {
  const v = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, size }) => {
    refs.current.forEach((el, id) => {
      const z = zoneOf(id);
      v.set(z.x + z.w / 2, z.pinY, z.z + z.d / 2).project(camera);
      const show = v.z < 1 && Math.abs(v.x) < 1.15 && Math.abs(v.y) < 1.15;
      el.style.visibility = show ? "visible" : "hidden";
      el.style.transform = `translate(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height}px) translate(-50%, -100%)`;
    });
  });
  return null;
}
function Pin({
  id,
  info,
  onClick,
  active,
  refs,
}: {
  id: ZoneId;
  info: DepotSummary["zones"][ZoneId];
  onClick: () => void;
  active: boolean;
  refs: PinRefs;
}) {
  return (
    <button
      ref={(el) => {
        if (el) refs.current.set(id, el);
        else refs.current.delete(id);
      }}
      onClick={onClick}
      style={{ visibility: "hidden" }}
      className={
        "absolute top-0 left-0 z-[5] flex items-center gap-1.5 rounded-full border bg-surface px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-ink shadow-[0_6px_18px_rgba(40,25,15,.2)] " +
        (active ? "border-brand" : "border-line hover:border-brand/50")
      }
    >
      <span
        className={
          "h-2 w-2 rounded-full " + (info.alerts ? "bg-bad" : "bg-navy")
        }
      />
      {ZONE_META[id].name}
      {info.alerts > 0 && (
        <span className="rounded-full bg-bad px-1.5 text-[10px] leading-4 text-white">
          {info.alerts}
        </span>
      )}
    </button>
  );
}

/* ---------- Visite à pied : on entre dans une pièce et on s'y promène ---------- */
type Rect = [number, number, number, number]; // x0, z0, x1, z1
/* Bâtiments (même emprise que les coques dessinées) : à l'intérieur, on se promène dans tout le bâtiment */
/* Bâtiments du plan V2 (l'ordre compte : la première emprise qui contient la pièce l'emporte) */
const BUILDINGS: Rect[] = [
  [96, 0, 111, 29], // cour (patio des fûts)
  [71, 45, 79, 50], // salle de repos - café
  [79, 45, 88, 50], // bureau télévente
  [0, 0, 71, 27], // DEP : stockage de masse
  [71, 0, 111, 50], // D01 et zone des quais (ouverts l'un sur l'autre)
  [111, 0, 141, 41], // D02
  [141, 0, 162, 50], // D03
  [141, 50, 162, 66], // D04
];
const inRect = (r: Rect, x: number, z: number) => x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3];
/* Racks, étagères, stocks au sol et cloisons à contourner (générés depuis le plan), plus le bloc des bureaux */
const RACKS: Rect[] = [...PLAN_OBSTACLES, [71, 44.85, 88, 50]];
/** un obstacle qui englobe toute la pièce visitée (la cour vue depuis la cour, les bureaux depuis les bureaux) est ignoré */
const covers = (r: Rect, a: Rect) => r[0] <= a[0] && r[1] <= a[1] && r[2] >= a[2] && r[3] >= a[3];
const EYE = 1.65;
const R = 0.35; // « épaisseur » du visiteur

/** Zone où l'on marche : le bâtiment qui contient la pièce, sinon la zone extérieure elle-même */
function walkArea(id: ZoneId): Rect {
  const z = zoneOf(id);
  const cx = z.x + z.w / 2, cz = z.z + z.d / 2;
  return BUILDINGS.find((b) => inRect(b, cx, cz)) || [z.x, z.z, z.x + z.w, z.z + z.d];
}
/** Point d'entrée : devant la pièce, côté façade (sud), en regardant vers le fond */
function entryOf(id: ZoneId): [number, number, number?] {
  const z = zoneOf(id);
  const a = walkArea(id);
  // dans les halls de racks, on entre par une allée transversale, face à une allée entre deux rangées
  // (allées libres relevées sur le plan V2 ; angle : 0 = vers le nord, π/2 = ouest, π = sud, -π/2 = est)
  const ENTRY: Partial<Record<ZoneId, [number, number, number?]>> = {
    soft: [112.6, 33.5, -Math.PI / 2], // D02 : rangées est-ouest, on regarde le long de l'allée
    vins: [148.5, 33.5],
    sirop: [154.5, 47.5],
    alcool: [148, 52.5, Math.PI],
    futs: [81, 28],
    verres: [84, 43],
    depose: [100.5, 47.5],
    bureau: [80.6, 48.8, -Math.PI / 2],
    cafe: [77.8, 48.8, Math.PI / 2],
    vide: [35.5, 24.5],
  };
  if (ENTRY[id]) return ENTRY[id]!;
  return [z.x + z.w / 2, Math.min(z.z + z.d - 2.5, a[3] - 1.2)];
}
function blocked(x: number, z: number, area: Rect) {
  if (x < area[0] + R || x > area[2] - R || z < area[1] + R || z > area[3] - R) return true;
  return RACKS.some((r) => !covers(r, area) && x > r[0] - R && x < r[2] + R && z > r[1] - R && z < r[3] + R);
}
export type WalkInput = { f: number; s: number; turn: number; run: boolean };

function Walker({ zone, input, onZone }: { zone: ZoneId; input: React.MutableRefObject<WalkInput>; onZone: (z: ZoneId | null) => void }) {
  const { camera, gl } = useThree() as unknown as { camera: THREE.PerspectiveCamera; gl: THREE.WebGLRenderer };
  const st = useRef({
    yaw: 0,
    pitch: -0.06,
    x: 0,
    z: 0,
    intro: 0,
    fromP: new THREE.Vector3(),
    fromQ: new THREE.Quaternion(),
    keys: new Set<string>(),
    last: null as ZoneId | null,
  });
  const area = useMemo(() => walkArea(zone), [zone]);
  useEffect(() => {
    const s = st.current;
    const [x, z, yaw0 = 0] = entryOf(zone);
    Object.assign(s, { x, z, yaw: yaw0, pitch: -0.06, intro: 0, last: null });
    s.fromP.copy(camera.position);
    s.fromQ.copy(camera.quaternion);
    const fov = camera.fov, near = camera.near;
    camera.fov = 62;
    camera.near = 0.1; // au plus près des racks sans les « traverser » à l'écran
    camera.updateProjectionMatrix();
    // regarder : glisser avec la souris ou le doigt
    const el = gl.domElement;
    let drag: { x: number; y: number; id: number } | null = null;
    const down = (e: PointerEvent) => {
      drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
    };
    const move = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId) return;
      const k = e.pointerType === "touch" ? 0.006 : 0.004;
      s.yaw += (e.clientX - drag.x) * k;
      s.pitch = Math.max(-1.1, Math.min(0.9, s.pitch + (e.clientY - drag.y) * k));
      drag.x = e.clientX;
      drag.y = e.clientY;
    };
    const up = (e: PointerEvent) => {
      if (drag?.id === e.pointerId) drag = null;
    };
    // e.code = position physique : ZQSD sur clavier AZERTY, WASD sur QWERTY
    const MOVE = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "ShiftLeft", "ShiftRight"];
    const kd = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (MOVE.includes(e.code)) {
        s.keys.add(e.code);
        if (e.code.startsWith("Arrow")) e.preventDefault();
      }
    };
    const ku = (e: KeyboardEvent) => s.keys.delete(e.code);
    const blur = () => s.keys.clear();
    el.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("keydown", kd);
    window.addEventListener("keyup", ku);
    window.addEventListener("blur", blur);
    return () => {
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("keydown", kd);
      window.removeEventListener("keyup", ku);
      window.removeEventListener("blur", blur);
      camera.fov = fov;
      camera.near = near;
      camera.updateProjectionMatrix();
    };
  }, [zone, camera, gl]);
  const q = useMemo(() => new THREE.Quaternion(), []);
  const e = useMemo(() => new THREE.Euler(0, 0, 0, "YXZ"), []);
  const p = useMemo(() => new THREE.Vector3(), []);
  useFrame((_, dtRaw) => {
    const s = st.current;
    const dt = Math.min(dtRaw, 0.05);
    const k = s.keys, i = input.current;
    const fwd = (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0) + i.f;
    const side = (k.has("KeyD") ? 1 : 0) - (k.has("KeyA") ? 1 : 0) + i.s;
    const turn = (k.has("ArrowRight") ? 1 : 0) - (k.has("ArrowLeft") ? 1 : 0) + i.turn;
    const speed = (k.has("ShiftLeft") || k.has("ShiftRight") || i.run ? 5 : 2.2) * dt;
    s.yaw -= turn * 1.8 * dt;
    if (s.intro >= 1 && (fwd || side)) {
      // yaw = 0 : on regarde vers le nord (z négatif)
      const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
      const dx = (-sin * fwd + cos * side) * speed, dz = (-cos * fwd - sin * side) * speed;
      // on glisse le long des obstacles : chaque axe est testé séparément
      if (!blocked(s.x + dx, s.z, area)) s.x += dx;
      if (!blocked(s.x, s.z + dz, area)) s.z += dz;
    }
    e.set(s.pitch, s.yaw, 0, "YXZ");
    q.setFromEuler(e);
    p.set(s.x, EYE + (fwd || side ? Math.abs(Math.sin(performance.now() / 160)) * 0.03 : 0), s.z);
    if (s.intro < 1) {
      // arrivée : la caméra descend jusqu'à hauteur d'yeux
      s.intro = Math.min(1, s.intro + Math.min(dtRaw, 0.25) / 1.1);
      const t = 1 - Math.pow(1 - s.intro, 3);
      camera.position.lerpVectors(s.fromP, p, t);
      camera.quaternion.slerpQuaternions(s.fromQ, q, t);
    } else {
      camera.position.copy(p);
      camera.quaternion.copy(q);
    }
    // pièce où l'on se trouve, pour l'affichage
    const here = ZONES.find((z) => s.x >= z.x && s.x <= z.x + z.w && s.z >= z.z && s.z <= z.z + z.d)?.id || null;
    if (here !== s.last) {
      s.last = here;
      onZone(here);
    }
  });
  return null;
}

function HoldButton({ label, onHold, children, className }: { label: string; onHold: (on: boolean) => void; children: React.ReactNode; className?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        onHold(true);
      }}
      onPointerUp={() => onHold(false)}
      onPointerCancel={() => onHold(false)}
      onLostPointerCapture={() => onHold(false)}
      onContextMenu={(e) => e.preventDefault()}
      className={
        "grid h-12 w-12 touch-none place-items-center rounded-2xl border border-line bg-surface/90 text-ink shadow-[0_6px_18px_rgba(40,25,15,.2)] select-none active:bg-brand active:text-white " +
        (className || "")
      }
    >
      {children}
    </button>
  );
}

/* Commandes affichées pendant la visite */
function WalkHud({ zone, here, input, onExit }: { zone: ZoneId; here: ZoneId | null; input: React.MutableRefObject<WalkInput>; onExit: () => void }) {
  const [hint, setHint] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setHint(false), 6000);
    const k = (e: KeyboardEvent) => e.key === "Escape" && onExit();
    window.addEventListener("keydown", k);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", k);
    };
  }, [onExit]);
  const hold = (key: keyof WalkInput, v: number) => (on: boolean) => {
    (input.current[key] as number) = on ? v : 0;
  };
  const arrow = (r: number) => (
    <svg viewBox="0 0 24 24" className="h-5 w-5" style={{ transform: `rotate(${r}deg)` }} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 19V5M5 12l7-7 7 7" />
    </svg>
  );
  const turnIcon = (flip: boolean) => (
    <svg viewBox="0 0 24 24" className="h-5 w-5" style={{ transform: flip ? "scaleX(-1)" : undefined }} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v4h-4" />
    </svg>
  );
  return (
    <>
      <div className="absolute top-3 left-3 z-[6] flex flex-wrap items-center gap-2">
        <span className="rounded-full border border-line bg-surface/95 px-3 py-1.5 text-[13px] font-semibold shadow-[0_6px_18px_rgba(40,25,15,.2)]">
          {here ? ZONE_META[here].name : `Près de : ${ZONE_META[zone].name}`}
        </span>
        <button type="button" onClick={onExit} className="rounded-full bg-ink px-3.5 py-1.5 text-[13px] font-semibold text-surface shadow-[0_6px_18px_rgba(40,25,15,.25)]">
          Sortir de la visite
        </button>
      </div>
      {hint && (
        <div className="pointer-events-none absolute top-14 left-1/2 z-[6] -translate-x-1/2 rounded-full bg-ink/90 px-3.5 py-1.5 text-center text-[13px] text-surface">
          <span className="hidden sm:inline">Z Q S D ou flèches pour marcher · Maj pour courir · glissez pour regarder · Échap pour sortir</span>
          <span className="sm:hidden">Boutons pour marcher · glissez pour regarder</span>
        </div>
      )}
      <div className="absolute bottom-3 left-3 z-[6] grid grid-cols-3 gap-1.5">
        <HoldButton label="Tourner à gauche" onHold={hold("turn", -1)}>{turnIcon(true)}</HoldButton>
        <HoldButton label="Avancer" onHold={hold("f", 1)}>{arrow(0)}</HoldButton>
        <HoldButton label="Tourner à droite" onHold={hold("turn", 1)}>{turnIcon(false)}</HoldButton>
        <HoldButton label="Pas de côté à gauche" onHold={hold("s", -1)}>{arrow(-90)}</HoldButton>
        <HoldButton label="Reculer" onHold={hold("f", -1)}>{arrow(180)}</HoldButton>
        <HoldButton label="Pas de côté à droite" onHold={hold("s", 1)}>{arrow(90)}</HoldButton>
      </div>
    </>
  );
}

/* Caméra : glisse vers la sélection */
function Rig({
  focus,
  home,
  paused,
}: {
  focus: { p: THREE.Vector3; dist: number } | null;
  home: { pos: THREE.Vector3; target: THREE.Vector3 };
  paused: boolean;
}) {
  const { camera, controls } = useThree() as unknown as {
    camera: THREE.PerspectiveCamera;
    controls: OrbitControlsImpl | null;
  };
  const anim = useRef<{
    t: number;
    fp: THREE.Vector3;
    tp: THREE.Vector3;
    ft: THREE.Vector3;
    tt: THREE.Vector3;
  } | null>(null);
  useEffect(() => {
    if (!controls || paused) return;
    const tt = focus ? focus.p.clone() : home.target.clone();
    let tp: THREE.Vector3;
    if (focus) {
      const dir = camera.position.clone().sub(controls.target).normalize();
      tp = focus.p.clone().add(dir.multiplyScalar(focus.dist));
      tp.y = Math.max(tp.y, focus.dist * 0.55);
    } else tp = home.pos.clone();
    anim.current = {
      t: 0,
      fp: camera.position.clone(),
      tp,
      ft: controls.target.clone(),
      tt,
    };
  }, [focus, controls, camera, home, paused]);
  useFrame((_, dt) => {
    const a = anim.current;
    if (!a || !controls || paused) return;
    a.t = Math.min(1, a.t + dt / 1.2);
    const k = 1 - Math.pow(1 - a.t, 3);
    camera.position.lerpVectors(a.fp, a.tp, k);
    controls.target.lerpVectors(a.ft, a.tt, k);
    controls.update();
    if (a.t >= 1) anim.current = null;
  });
  return null;
}

export default function DepotScene({
  summary,
  selection,
  onSelect,
  interactive = true,
  autoRotate = false,
}: {
  summary: DepotSummary;
  selection: Selection;
  onSelect: (s: Selection) => void;
  interactive?: boolean;
  autoRotate?: boolean;
}) {
  const dark = useDark();
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const m = matchMedia("(max-width: 640px)");
    const f = () => setNarrow(m.matches);
    f();
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  // sur téléphone, l'écran est étroit : on recule et on centre sur les bâtiments
  const home = useMemo(
    () =>
      narrow
        ? {
            pos: new THREE.Vector3(170, 230, 250),
            target: new THREE.Vector3(85, 0, 30),
          }
        : {
            pos: new THREE.Vector3(104, 110, 170),
            target: new THREE.Vector3(80, 0, 32),
          },
    [narrow],
  );
  const placed = summary.vehicles
    .slice(0, SPOTS.length)
    .map((v, i) => ({ v, spot: SPOTS[i] }));
  const pinRefs = useRef(new Map<ZoneId, HTMLButtonElement>());
  // visite à pied : la pièce où l'on est entré (null = vue d'en haut)
  const [walk, setWalk] = useState<ZoneId | null>(null);
  const [here, setHere] = useState<ZoneId | null>(null);
  const walkInput = useRef<WalkInput>({ f: 0, s: 0, turn: 0, run: false });
  const enter = (id: ZoneId) => {
    walkInput.current = { f: 0, s: 0, turn: 0, run: false };
    setHere(id);
    setWalk(id);
    // la fiche de la zone se ferme pendant la visite (elle cacherait les commandes) et revient à la sortie
    onSelect(null);
  };
  const walkRef = useRef<ZoneId | null>(null);
  walkRef.current = here || walk;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const exitWalk = useCallback(() => {
    const z = walkRef.current;
    setWalk(null);
    if (z) onSelectRef.current({ type: "zone", id: z });
  }, []);
  // décor Blender chargé : la maquette simple et ses zones opaques s'effacent
  const [model, setModel] = useState(false);
  const onModelReady = useCallback(() => setModel(true), []);
  const staff = useMemo(() => summary.staff || [], [summary.staff]);
  const spots = useMemo(() => standingSpots(staff), [staff]);
  const focus = useMemo(() => {
    if (!selection) return null;
    if (selection.type === "zone") {
      const z = zoneOf(selection.id);
      return { p: center(selection.id), dist: Math.max(z.w, z.d) * 1.25 + 22 };
    }
    if (selection.type === "staff") {
      const at = spots.get(selection.id);
      return at ? { p: new THREE.Vector3(at[0], 0, at[1]), dist: 16 } : null;
    }
    const p = placed.find((x) => x.v.id === selection.id);
    return p
      ? { p: new THREE.Vector3(p.spot[0], 0, p.spot[1]), dist: 28 }
      : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection]);
  const click = (s: Selection) => (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (e.delta > 6) return;
    onSelect(s);
  };
  const pinned = ZONES.filter(
    (z) =>
      !narrow ||
      summary.zones[z.id]?.alerts > 0 ||
      (selection?.type === "zone" && selection.id === z.id),
  );
  return (
    <div className="relative h-full w-full overflow-hidden">
      <Canvas
        resize={{ scroll: false, debounce: { scroll: 0, resize: 0 } }}
        shadows
        dpr={[1, 1.75]}
        camera={{ position: [120, 240, 320], fov: 36, near: 1, far: 1200 }}
        gl={{ antialias: true, alpha: true }}
        onPointerMissed={() => !walk && onSelect(null)}
      >
        <hemisphereLight args={["#fff4e8", "#6b5a4c", dark ? 0.5 : 0.8]} />
        <directionalLight
          position={[140, 140, 100]}
          intensity={dark ? 0.9 : 1.25}
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-bias={-0.0005}
        >
          <orthographicCamera
            attach="shadow-camera"
            args={[-200, 200, 90, -90, 1, 500]}
          />
        </directionalLight>
        {/* sol autour du site */}
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[80, -0.03, 32]}
          receiveShadow
        >
          <planeGeometry args={[440, 240]} />
          <Mat c={dark ? "#2a2523" : "#e7e1d8"} />
        </mesh>
        {/* décor modélisé dans Blender d'après le plan V2 ; pendant le chargement, seules les zones s'affichent */}
        <DepotModel onReady={onModelReady} legacy={null} />

        {ZONES.map((z) => {
          const info = summary.zones[z.id];
          const on = selection?.type === "zone" && selection.id === z.id;
          return (
            <mesh
              key={z.id}
              position={[z.x + z.w / 2, 0.06, z.z + z.d / 2]}
              receiveShadow
              onClick={
                interactive && !walk ? click({ type: "zone", id: z.id }) : undefined
              }
              onDoubleClick={
                interactive && !walk
                  ? (e: ThreeEvent<MouseEvent>) => {
                      e.stopPropagation();
                      enter(z.id);
                    }
                  : undefined
              }
            >
              <boxGeometry args={[z.w, 0.12, z.d]} />
              {model ? (
                // décor Blender : la zone reste cliquable mais ne se voit que sélectionnée ou en alerte
                // (clé distincte : Three.js doit créer un matériau transparent, pas réutiliser l'opaque)
                <Mat
                  key="voile"
                  c={on ? "#ce0013" : "#d6333a"}
                  transparent
                  opacity={on ? 0.32 : info?.alerts ? 0.18 : 0}
                  depthWrite={false}
                />
              ) : (
                <Mat
                  key="sol"
                  c={z.color}
                  emissive={on ? "#ce0013" : info?.alerts ? "#d6333a" : "#000000"}
                  emissiveIntensity={on ? 0.28 : info?.alerts ? 0.12 : 0}
                />
              )}
            </mesh>
          );
        })}
        {/* circulation, livraisons, chariots et préparateurs en mouvement */}
        <DepotActivity dense={interactive} />
        {staff
          .filter((s) => s.present && spots.has(s.id))
          .map((s) => (
            <Person
              key={s.id}
              s={s}
              at={spots.get(s.id)!}
              selected={selection?.type === "staff" && selection.id === s.id}
              onSelect={click({ type: "staff", id: s.id })}
            />
          ))}
        {placed.map(({ v, spot }) => (
          <Truck
            key={v.id}
            v={v}
            spot={spot}
            selected={selection?.type === "vehicle" && selection.id === v.id}
            onSelect={click({ type: "vehicle", id: v.id })}
          />
        ))}
        {interactive && !walk && <PinProjector refs={pinRefs} />}
        {walk && <Walker zone={walk} input={walkInput} onZone={setHere} />}
        <OrbitControls
          makeDefault
          enabled={!walk}
          enableDamping
          dampingFactor={0.08}
          maxPolarAngle={Math.PI * 0.45}
          minDistance={18}
          maxDistance={420}
          enablePan={interactive}
          enableZoom={interactive}
          autoRotate={autoRotate}
          autoRotateSpeed={0.4}
          target={[80, 0, 32]}
        />
        <Rig focus={focus} home={home} paused={!!walk} />
      </Canvas>
      {walk && <WalkHud zone={walk} here={here} input={walkInput} onExit={exitWalk} />}
      {interactive &&
        !walk &&
        pinned.map((z) => (
          <Pin
            key={z.id}
            refs={pinRefs}
            id={z.id}
            info={summary.zones[z.id]}
            active={selection?.type === "zone" && selection.id === z.id}
            onClick={() => enter(z.id)}
          />
        ))}
    </div>
  );
}

import type { ReactNode } from 'react'
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { LineMaterial } from 'three/addons/lines/LineMaterial.js'
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import world from 'world-atlas/countries-110m.json'
import type { Insights } from '../lib/data'
import { count, pct } from '../lib/data'
import type { AirportCode } from '../lib/globeData'
import { DEST_AT, GLOBE_AIRPORTS } from '../lib/globeData'
import { LAND_ROWS, LAND_STEP } from '../lib/landDots'
import type { Active } from './HeroGlobe'
import { Num } from './ui'

const BG = '#070b14'
const TILT = 17 * (Math.PI / 180) // how far the axis leans to the right
const HOME = { lat: 30, lon: -98 } // the resting view: the US, with Hawaii and the Caribbean in sight
const DISTANCE = 2.8 // camera to globe center, in globe radii
const CLUSTER = { lat: 40.65, lon: -74.2 } // the middle of the four airports, as drawn
const REACH = 0.85 // how close to the globe's edge the airports may go (1 = the edge)
const LET_GO = 65 // once they arrive they hold still, until the cursor is this many pixels away
const SPEED = { follow: 3, home: 3 } // how quickly it turns to the cursor and back home (higher is faster)
const SWAY = { lat: 1, lon: 3, seconds: 24 } // the slow drift when nothing is happening
const RAD = Math.PI / 180
const FORWARD = new THREE.Vector3(0, 0, 1)
const RIM = '0.24' // strength of the light at the globe's edge, the same just inside and just outside it
const IDLE = 0.6 // arc brightness when no airport is highlighted

/** Label position next to each dot, in pixels, so the four never overlap. */
const LABEL: Record<AirportCode, { left: boolean; dy: number }> = {
  EWR: { left: true, dy: -5 },
  PHL: { left: true, dy: 5 },
  LGA: { left: false, dy: -11 },
  JFK: { left: false, dy: 5 },
}

function toVector(lat: number, lon: number, radius = 1) {
  const ring = Math.cos(lat * RAD) * radius
  return new THREE.Vector3(ring * Math.sin(lon * RAD), Math.sin(lat * RAD) * radius, ring * Math.cos(lon * RAD))
}

/** The middle of every ocean dot: the whole even grid, minus the dots on land. */
function oceanDots() {
  return LAND_ROWS.flatMap((row, k) => {
    const lat = -90 + (k + 0.5) * LAND_STEP
    const inRow = Math.max(1, Math.round((360 * Math.cos(lat * RAD)) / LAND_STEP))
    const land = new Set(row.split(' ').filter(Boolean).flatMap((run) => {
      const [first, end = first + 1] = run.split('-').map(Number)
      return Array.from({ length: end - first }, (_, i) => first + i)
    }))
    return Array.from({ length: inRow }, (_, i) => i)
      .filter((i) => !land.has(i))
      .map((i) => toVector(lat, -180 + ((i + 0.5) * 360) / inRow))
  })
}

/** Shared shading. `facing` is above 0 on the near side; `lit` is 1 where the light (up and to the left) hits. */
const SHADE = `
  const vec3 LIGHT = vec3(-0.36, 0.42, 0.833);
  float facingOf(vec3 n, vec3 eye) { return dot(normalize(n), normalize(eye)); }
  float litOf(vec3 n) { return smoothstep(0.05, 1.0, dot(normalize(n), LIGHT)); }
`

/** Round, sharp-edged dots on the globe: big and bright toward the light, small and dim toward the edge.
 *  `back` is how strongly the far side shows through. */
function dots(points: THREE.Vector3[], focal: { value: number }, color: string, size: number, opacity: number, back: number) {
  return new THREE.Points(
    new THREE.BufferGeometry().setFromPoints(points),
    new THREE.ShaderMaterial({
      uniforms: { focal, size: { value: size }, opacity: { value: opacity }, back: { value: back }, color: { value: rgb(color) } },
      transparent: true,
      depthTest: false, // the shader knows which side a dot is on
      depthWrite: false,
      vertexShader: `
        ${SHADE}
        uniform float focal;
        uniform float size;
        uniform float opacity;
        uniform float back;
        varying float px;
        varying float alpha;
        void main() {
          vec4 p = modelViewMatrix * vec4(position, 1.0);
          vec3 n = normalMatrix * position;
          float facing = facingOf(n, -p.xyz);
          float lit = litOf(n);
          px = max(size * focal / -p.z * (facing > 0.0 ? mix(0.42, 1.0, lit) : 0.6), 1.2);
          alpha = facing > 0.0 ? opacity * mix(0.16, 1.0, lit) * smoothstep(0.0, 0.6, facing) : back * smoothstep(0.0, 0.3, -facing);
          gl_PointSize = px + 1.0;
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: `
        uniform vec3 color;
        varying float px;
        varying float alpha;
        void main() {
          float r = length(gl_PointCoord - 0.5) * (px + 1.0);
          gl_FragColor = vec4(color, alpha * (1.0 - smoothstep(px * 0.5 - 0.5, px * 0.5 + 0.5, r)));
        }`,
    }),
  )
}

/** Coastlines and country borders. The file stores each line once, as steps from the point before. */
function outlinePoints() {
  const { scale, translate } = world.transform
  return world.arcs.flatMap((arc) => {
    let [x, y] = [0, 0]
    const path = arc.map(([dx, dy]) => {
      x += dx
      y += dy
      return [x * scale[0] + translate[0], y * scale[1] + translate[1]]
    })
    return path.slice(1).flatMap(([lon, lat], i) => {
      const [lon0, lat0] = path[i]
      // The flat map is cut at the date line and the South Pole. Those cuts are not coastlines.
      const cut = (Math.abs(lon) > 179.9 && Math.abs(lon0) > 179.9) || (lat < -89 && lat0 < -89)
      return cut ? [] : [...toVector(lat0, lon0).toArray(), ...toVector(lat, lon).toArray()]
    })
  })
}

/** Outlines of a set width in pixels, shaded like the dots. The far side is left out: seen through
 *  the US, its coastlines look like state borders. */
function outlines(geometry: LineSegmentsGeometry, width: number, opacity: number) {
  const material = new LineMaterial({ color: '#eef2f8', linewidth: width, transparent: true, opacity, depthTest: false, depthWrite: false })
  material.vertexShader = material.vertexShader.replace('void main() {', `${SHADE}
    varying float shade;
    void main() {
      vec3 at = position.y < 0.5 ? instanceStart : instanceEnd;
      vec3 n = normalMatrix * at;
      float facing = facingOf(n, -(modelViewMatrix * vec4(at, 1.0)).xyz);
      shade = mix(0.3, 1.0, litOf(n)) * smoothstep(0.0, 0.35, facing);`)
  material.fragmentShader = material.fragmentShader
    .replace('void main() {', 'varying float shade;\nvoid main() {')
    .replace('gl_FragColor = vec4( diffuseColor.rgb, alpha );', 'gl_FragColor = vec4( diffuseColor.rgb, alpha * shade );')
  return new LineSegments2(geometry, material)
}

const AIR = '#a9bfd8' // the thin light around the globe

/** The ball itself: nearly the page color, a little lighter where lit, with light gathering at its edge. */
function ball() {
  return new THREE.Mesh(new THREE.SphereGeometry(0.996, 128, 96), new THREE.ShaderMaterial({
    uniforms: { base: { value: rgb(BG) }, air: { value: rgb(AIR) } },
    vertexShader: `
      varying vec3 n;
      varying vec3 eye;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        n = normalMatrix * normal;
        eye = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      ${SHADE}
      uniform vec3 base;
      uniform vec3 air;
      varying vec3 n;
      varying vec3 eye;
      void main() {
        float rim = pow(1.0 - max(facingOf(n, eye), 0.0), 4.0);
        float side = 0.65 + 0.35 * dot(normalize(n.xy + 1e-5), vec2(-0.65, 0.76));
        gl_FragColor = vec4(base + air * (0.055 * litOf(n) + ${RIM} * rim * side), 1.0);
      }`,
  }))
}

/** Color as plain screen values, for shaders that write straight to the screen. */
const rgb = (hex: string) => new THREE.Vector3(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255))

/** The ring of fine dots and soft light around the globe's edge. It always faces the camera. */
function edgeRing(focal: { value: number }, time: { value: number }) {
  const edge = DISTANCE / Math.sqrt(DISTANCE ** 2 - 1) // where the globe's outline falls on this plane
  const ring = new THREE.Group()
  const rows = [[1.012, 0.0062, 0.75], [1.028, 0.0048, 0.5], [1.044, 0.0036, 0.32]]
  const count = 260
  const position: number[] = []
  const look: number[] = []
  rows.forEach(([radius, size, opacity], row) => {
    for (let i = 0; i < count; i++) {
      const angle = ((i + row / 2) / count) * 2 * Math.PI
      position.push(Math.cos(angle) * edge * radius, Math.sin(angle) * edge * radius, 0)
      look.push(size, opacity, angle)
    }
  })
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('look', new THREE.Float32BufferAttribute(look, 3))
  const color = { value: rgb('#b6c2d2') }
  ring.add(new THREE.Points(geometry, new THREE.ShaderMaterial({
    uniforms: { focal, time, color },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute vec3 look;
      uniform float focal;
      uniform float time;
      varying float px;
      varying float opacity;
      void main() {
        // Slow swells travel around the ring, like a quiet audio visualizer.
        float swell = 0.5 + 0.3 * sin(look.z * 3.0 + time * 0.5) + 0.2 * sin(look.z * 7.0 - time * 0.8);
        vec4 p = modelViewMatrix * vec4(position * (1.0 + 0.012 * swell * (1.0 - look.y)), 1.0);
        px = max(look.x * focal / -p.z, 1.2);
        opacity = look.y * (0.45 + 0.55 * swell);
        gl_PointSize = px + 1.0;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform vec3 color;
      varying float px;
      varying float opacity;
      void main() {
        float r = length(gl_PointCoord - 0.5) * (px + 1.0);
        gl_FragColor = vec4(color, opacity * (1.0 - smoothstep(px * 0.5 - 0.5, px * 0.5 + 0.5, r)));
      }`,
  })))
  ring.add(new THREE.Mesh(new THREE.RingGeometry(edge * 0.99, edge * 1.09, 160), new THREE.ShaderMaterial({
    uniforms: { edge: { value: edge }, color: { value: rgb(AIR) } },
    transparent: true,
    depthWrite: false,
    vertexShader: 'varying vec2 at; void main() { at = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform float edge;
      uniform vec3 color;
      varying vec2 at;
      void main() {
        float out_ = clamp((length(at) / edge - 1.0) / 0.09, 0.0, 1.0);
        float side = 0.65 + 0.35 * dot(normalize(at), vec2(-0.65, 0.76));
        gl_FragColor = vec4(color, ${RIM} * pow(1.0 - out_, 3.0) * side);
      }`,
  })))
  return ring
}

class ArcCurve extends THREE.Curve<THREE.Vector3> {
  readonly angle: number
  /** `onGround` draws the same route flat on the surface, as the arc's reflection. */
  constructor(private from: THREE.Vector3, private to: THREE.Vector3, private onGround = false) {
    super()
    this.angle = from.angleTo(to)
  }
  getPoint(t: number, target = new THREE.Vector3()) {
    const s = Math.sin(this.angle)
    const height = this.onGround ? 0.002 : 4 * t * (1 - t) * (0.05 + 0.24 * this.angle)
    return target
      .copy(this.from).multiplyScalar(Math.sin((1 - t) * this.angle) / s)
      .addScaledVector(this.to, Math.sin(t * this.angle) / s)
      .multiplyScalar(1.002 + height)
  }
}

/** All arcs of one airport as one mesh: a bright core, a soft glow around it, and moving dashes. */
function airportArcs(from: THREE.Vector3, routes: readonly string[], time: { value: number }, moving: boolean) {
  const tubes = routes.flatMap((code, i) => [false, true].map((onGround) => {
    const curve = new ArcCurve(from, toVector(...DEST_AT[code]), onGround)
    const tube = new THREE.TubeGeometry(curve, 96, 0.007, 10)
    const n = tube.attributes.position.count
    // Dash count grows with length, so dashes look alike on short and long routes.
    const dash = new Float32Array(n * 2).map((_, j) => (j % 2 ? i * 0.37 : Math.max(1, curve.angle / 0.11)))
    tube.setAttribute('dash', new THREE.BufferAttribute(dash, 2))
    // Direction of the arc at each of the 97 rings of 11 points, for the shader.
    const along = Array.from({ length: 97 }, (_, ring) => curve.getTangentAt(ring / 96).toArray())
    tube.setAttribute('along', new THREE.Float32BufferAttribute(along.flatMap((t) => Array(11).fill(t).flat()), 3))
    tube.setAttribute('ground', new THREE.BufferAttribute(new Float32Array(n).fill(onGround ? 1 : 0), 1))
    return tube
  }))
  const material = new THREE.ShaderMaterial({
    uniforms: { level: { value: IDLE }, time },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec2 dash;
      attribute vec3 along;
      attribute float ground;
      varying float onGround;
      varying float place;
      varying vec3 n;
      varying vec3 toEye;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        onGround = ground;
        place = uv.x * dash.x + dash.y;
        n = normalMatrix * normal;
        // Look at the tube side-on, so arcs stay bright where they point toward the camera.
        vec3 dir = normalize(normalMatrix * along);
        toEye = -p.xyz + dir * dot(p.xyz, dir);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform float level;
      uniform float time;
      varying float place;
      varying float onGround;
      varying vec3 n;
      varying vec3 toEye;
      void main() {
        float facing = max(dot(normalize(n), normalize(toEye)), 0.0);
        float core = smoothstep(0.95, 0.99, facing);
        float glow = pow(facing, 5.0) * 0.22;
        ${moving
          ? 'float f = fract(place - time * 0.16); float lit = 0.3 + 0.7 * smoothstep(0.0, 0.08, f) * (1.0 - smoothstep(0.45, 0.55, f));'
          : 'float lit = 0.7;'}
        gl_FragColor = vec4(vec3(0.961, 0.702, 0.004), mix((core + glow) * lit, pow(facing, 3.0) * 0.16, onGround) * level);
      }`,
  })
  const mesh = new THREE.Mesh(mergeGeometries(tubes), material)
  tubes.forEach((tube) => tube.dispose())
  return { mesh, material }
}

interface Props {
  active: Active | null
  insights?: Insights
  onActive: (active: Active | null) => void
  onOpen: (code: AirportCode) => void
}

export default function GlobeScene(props: Props): ReactNode {
  const box = useRef<HTMLDivElement>(null)
  const tip = useRef<HTMLDivElement>(null)
  const markers = useRef(new Map<AirportCode, HTMLDivElement>())
  const latest = useRef(props)
  const wake = useRef(() => {})
  useEffect(() => {
    latest.current = props
    wake.current()
  })

  useEffect(() => {
    const el = box.current!
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true })
    } catch {
      return // no WebGL: the hero text and airport buttons are enough
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setClearColor(BG)
    renderer.domElement.style.maskImage = 'linear-gradient(transparent, black 3%)' // tall arcs fade at the top, not cut off
    el.prepend(renderer.domElement)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 10)
    camera.position.z = DISTANCE
    camera.updateMatrixWorld() // labels are placed before the first render, which would otherwise do this
    const globe = new THREE.Group()
    scene.add(globe)
    const focal = { value: 1 } // screen pixels per globe radius, one radius away
    const time = { value: 0 }
    // Drawn in order: the ball (which also hides arcs behind it), the surface, then arcs.
    globe.add(ball())
    const lines = new LineSegmentsGeometry().setPositions(outlinePoints())
    const dests = [...new Set(GLOBE_AIRPORTS.flatMap((a) => a.routes as readonly string[]))]
    const layers = [
      dots(oceanDots(), focal, '#a3aebd', 0.0098, 0.8, 0.07),
      outlines(lines, 4, 0.06),
      outlines(lines, 1.05, 0.95),
      dots(dests.map((code) => toVector(...DEST_AT[code], 1.003)), focal, '#f5b301', 0.015, 1, 0),
    ]
    layers.forEach((layer, i) => {
      layer.renderOrder = i + 1
      globe.add(layer)
    })
    scene.add(edgeRing(focal, time))
    const airports = GLOBE_AIRPORTS.map(({ code, at, routes }) => {
      const position = toVector(at[0], at[1], 1.002)
      const arcs = airportArcs(position, routes, time, !still)
      arcs.mesh.renderOrder = 10
      globe.add(arcs.mesh)
      return { code, position, material: arcs.material, x: 0, y: 0, visible: false }
    })

    const view = { ...HOME }
    let [width, height, roomRight] = [1, 1, 1]
    let [frame, last, onScreen, clock, radius] = [0, 0, true, 0, 1]
    let cursor: { x: number; y: number } | null = null // a mouse over the globe, in canvas pixels
    let held: { x: number; y: number } | null = null // where the cursor was when the airports reached it
    let press: { x: number; y: number } | null = null
    const spot = new THREE.Vector3()

    const overGlobe = () => cursor !== null && Math.hypot(cursor.x - width / 2, cursor.y - height / 2) < radius * 1.1

    /** The view that puts the airports under a point on the canvas. */
    function viewFor(point: { x: number; y: number }) {
      let [x, y] = [(point.x - width / 2) / radius, (height / 2 - point.y) / radius]
      const limit = Math.min(1, REACH / Math.max(Math.hypot(x, y), 1e-6))
      ;[x, y] = [x * limit, y * limit]
      // Follow the line of sight through that point to where it meets the globe.
      const edge = Math.sqrt(DISTANCE ** 2 - 1)
      spot.set(x / edge, y / edge, -1).normalize()
      const along = -spot.z * DISTANCE
      spot.multiplyScalar(along - Math.sqrt(along ** 2 - DISTANCE ** 2 + 1))
      spot.z += DISTANCE
      spot.applyAxisAngle(FORWARD, TILT) // undo the lean of the axis
      // Turn sideways until the airports are at the right x, then tip until they are at the right y.
      const flat = Math.cos(CLUSTER.lat * RAD)
      const side = Math.asin(Math.max(-0.98, Math.min(0.98, spot.x / flat)))
      const tip = Math.atan2(Math.sin(CLUSTER.lat * RAD), flat * Math.cos(side)) - Math.atan2(spot.y, spot.z)
      return { lat: tip / RAD, lon: CLUSTER.lon - side / RAD }
    }

    /** Where the globe wants to face: airports under the cursor, or swaying gently around home. */
    function goal() {
      if (cursor && overGlobe()) return viewFor(held ?? cursor)
      const phase = (2 * Math.PI * clock) / SWAY.seconds
      return { lat: HOME.lat + SWAY.lat * Math.sin(phase * 0.7), lon: HOME.lon + SWAY.lon * Math.sin(phase) }
    }

    function draw(now: number) {
      frame = 0
      const dt = Math.min(0.1, last ? (now - last) / 1000 : 0)
      last = now
      if (held && (!cursor || !overGlobe() || Math.hypot(cursor.x - held.x, cursor.y - held.y) > LET_GO)) held = null
      // Airports light up only once they have arrived, not while they sweep past the cursor.
      if (cursor) setHover(held || still ? hit(cursor, 14) : null)
      const { active } = latest.current
      // After a tap (no cursor) the globe stays put, so a second tap finds the same airport.
      if (!still && (!active || active.turn || cursor)) {
        clock += dt
        const to = active?.turn ? HOME : goal()
        const pull = 1 - Math.exp(-(cursor ? SPEED.follow : SPEED.home) * dt)
        view.lon += (to.lon - view.lon) * pull
        view.lat += (to.lat - view.lat) * pull
        if (cursor && !held && overGlobe() && Math.hypot(to.lon - view.lon, to.lat - view.lat) < 4) held = { ...cursor }
      }
      globe.rotation.set(view.lat * RAD, -view.lon * RAD, -TILT, 'ZXY')
      globe.updateMatrixWorld()

      if (!still) time.value += dt
      for (const a of airports) {
        const brightness = !active ? IDLE : active.code === a.code ? 1.2 : 0.04
        const level = a.material.uniforms.level
        level.value += (brightness - level.value) * (still ? 1 : 1 - Math.exp(-10 * dt))
        spot.copy(a.position).applyMatrix4(globe.matrixWorld)
        a.visible = spot.z > 1 / DISTANCE + 0.03
        spot.project(camera)
        a.x = ((spot.x + 1) / 2) * width
        a.y = ((1 - spot.y) / 2) * height
        const marker = markers.current.get(a.code)!
        marker.style.transform = `translate(${a.x}px, ${a.y}px)`
        marker.style.opacity = a.visible ? '1' : '0'
      }
      const card = tip.current
      const chosen = airports.find((a) => a.code === active?.code)
      if (card && chosen) {
        // Above all four dots (or below, near the top), so it never covers a neighbor.
        const above = Math.min(...airports.map((a) => a.y)) - card.offsetHeight - 26
        const top = above >= 0 ? above : Math.max(...airports.map((a) => a.y)) + 26
        const left = Math.min(roomRight - card.offsetWidth - 8, Math.max(8, chosen.x - card.offsetWidth / 2))
        card.style.transform = `translate(${left}px, ${top}px)`
        card.style.opacity = chosen.visible ? '1' : '0'
      }
      renderer.render(scene, camera)
      if (!still) request()
    }
    function request() {
      if (!frame && onScreen) frame = requestAnimationFrame(draw)
    }
    wake.current = request

    const resize = new ResizeObserver(() => {
      width = el.clientWidth
      height = el.clientHeight
      // On wide screens the canvas runs past the page edge, but the tooltip must not.
      roomRight = Math.min(width, document.documentElement.clientWidth - el.getBoundingClientRect().left)
      renderer.setSize(width, height)
      camera.aspect = width / height
      radius = Math.min(width, height) * 0.455 // leaves room for the ring of dots
      camera.fov = (2 * Math.atan(height / 2 / (radius * Math.sqrt(DISTANCE ** 2 - 1)))) / RAD
      camera.updateProjectionMatrix()
      focal.value = radius * Math.sqrt(DISTANCE ** 2 - 1) * renderer.getPixelRatio()
      request()
    })
    resize.observe(el)
    const seen = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting
      last = 0
      request()
    })
    seen.observe(el)

    /** The airport whose dot or label is nearest to the pointer, if one is close. */
    function hit({ x: px, y: py }: { x: number; y: number }, reach: number) {
      const near = airports.filter((a) => a.visible).map((a) => {
        const { left, dy } = LABEL[a.code]
        const side = (px - a.x) * (left ? -1 : 1)
        const past = side > 0 ? Math.max(0, side - 34) : -side
        return { code: a.code, gap: Math.hypot(past, py - a.y - (side > 8 ? dy : 0)) }
      }).sort((a, b) => a.gap - b.gap)[0]
      return near && near.gap <= reach ? near.code : null
    }
    function setHover(code: AirportCode | null) {
      const { active, onActive } = latest.current
      if (code !== (active?.code ?? null)) onActive(code ? { code, turn: false } : null)
      el.style.cursor = code ? 'pointer' : ''
    }
    function locate(event: PointerEvent) {
      const rect = el.getBoundingClientRect()
      return { x: event.clientX - rect.left, y: event.clientY - rect.top }
    }
    const listeners: { [K in 'pointerleave' | 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel']: (event: PointerEvent) => void } = {
      pointerleave: (event) => {
        cursor = null
        press = null
        if (event.pointerType === 'mouse') setHover(null)
      },
      pointerdown: (event) => { press = event.button === 0 ? locate(event) : null },
      pointermove: (event) => {
        if (event.pointerType !== 'mouse') return // touch has no cursor to follow
        cursor = locate(event)
        request()
      },
      pointerup: (event) => {
        const at = locate(event)
        const tapped = press && Math.hypot(at.x - press.x, at.y - press.y) < 8
        press = null
        if (!tapped) return
        const mouse = event.pointerType === 'mouse'
        const code = hit(at, mouse ? 14 : 28)
        // Touch has no hover: the first tap shows the airport, a second tap opens it.
        if (code && (mouse || latest.current.active?.code === code)) latest.current.onOpen(code)
        else setHover(code)
      },
      pointercancel: () => { press = null }, // the page started scrolling
    }
    const pairs = Object.entries(listeners) as [keyof typeof listeners, (event: PointerEvent) => void][]
    pairs.forEach(([name, listener]) => el.addEventListener(name, listener))

    return () => {
      cancelAnimationFrame(frame)
      wake.current = () => {}
      resize.disconnect()
      seen.disconnect()
      pairs.forEach(([name, listener]) => el.removeEventListener(name, listener))
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Points) {
          object.geometry.dispose()
          object.material.dispose()
        }
      })
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [])

  const { active, insights } = props
  const airport = GLOBE_AIRPORTS.find((a) => a.code === active?.code)
  const past = insights?.groups.find((g) => g.grouping === 'airport' && g.level === active?.code)
  return (
    // The buttons below the globe do the same for keyboards and screen readers.
    <div ref={box} aria-hidden className="globe absolute inset-0 touch-manipulation select-none overflow-hidden">
      {GLOBE_AIRPORTS.map(({ code }) => {
        const { left, dy } = LABEL[code]
        const on = active?.code === code
        return (
          <div
            key={code}
            ref={(node) => {
              if (node) markers.current.set(code, node)
              return () => { markers.current.delete(code) }
            }}
            className={`pointer-events-none absolute left-0 top-0 opacity-0 ${on ? 'z-10' : ''}`}
          >
            {on && (
              <svg viewBox="-40 -40 80 80" className="globe-ripple">
                {[0, 1, 2].map((i) => <circle key={i} r="36" pathLength={24} />)}
              </svg>
            )}
            <span className="globe-dot" />
            <span
              className={`absolute bg-bg/70 font-mono text-[11px] font-medium leading-none tracking-wider [text-shadow:0_0_3px_var(--color-bg),0_0_6px_var(--color-bg)] ${on ? 'text-ink' : 'text-accent'} ${left ? 'right-2.5' : 'left-2.5'}`}
              style={{ top: dy - 5.5 }}
            >
              {code}
            </span>
          </div>
        )
      })}
      {airport && (
        <div ref={tip} className="pointer-events-none absolute left-0 top-0 z-20 whitespace-nowrap border border-line bg-panel px-4 py-3 text-xs text-muted opacity-0">
          <p className="text-sm font-medium text-ink">{airport.name}</p>
          <p className="mt-1.5"><Num className="text-ink">{count(airport.flights2026)}</Num> flights in 2026 (Jan-Aug)</p>
          {past && <p className="mt-1"><Num className="text-ink">{pct(past.on_time_pct)}</Num> left on time in 2023-24</p>}
        </div>
      )}
    </div>
  )
}

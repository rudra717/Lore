import { Canvas, useFrame } from "@react-three/fiber";
import { Float, MeshDistortMaterial, Sparkles } from "@react-three/drei";
import { Suspense, useMemo, useRef } from "react";
import * as THREE from "three";

function Orb() {
  const ref = useRef<THREE.Mesh>(null);
  useFrame((state) => {
    if (!ref.current) return;
    const t = state.clock.elapsedTime;
    ref.current.rotation.y = t * 0.18;
    ref.current.rotation.x = Math.sin(t * 0.25) * 0.18;
  });
  return (
    <Float speed={1.2} rotationIntensity={0.6} floatIntensity={1.4}>
      <mesh ref={ref} scale={2.4}>
        <icosahedronGeometry args={[1, 32]} />
        <MeshDistortMaterial
          color="#7c5cff"
          emissive="#ff8a3d"
          emissiveIntensity={0.35}
          roughness={0.18}
          metalness={0.6}
          distort={0.42}
          speed={1.6}
        />
      </mesh>
    </Float>
  );
}

function Ring({ radius, tilt, color }: { radius: number; tilt: number; color: string }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame((state) => {
    if (!ref.current) return;
    ref.current.rotation.z = state.clock.elapsedTime * 0.15;
  });
  return (
    <mesh ref={ref} rotation={[tilt, 0, 0]}>
      <torusGeometry args={[radius, 0.012, 16, 200]} />
      <meshBasicMaterial color={color} transparent opacity={0.55} />
    </mesh>
  );
}

function Stars() {
  const points = useMemo(() => {
    const positions = new Float32Array(2400 * 3);
    for (let i = 0; i < 2400; i++) {
      const r = 8 + Math.random() * 14;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      positions[i * 3 + 2] = r * Math.cos(phi);
    }
    return positions;
  }, []);
  return (
    <points>
      <bufferGeometry>
        <bufferAttribute
          attach="attributes-position"
          args={[points, 3]}
          count={points.length / 3}
        />
      </bufferGeometry>
      <pointsMaterial size={0.025} color="#ffffff" sizeAttenuation transparent opacity={0.6} />
    </points>
  );
}

export function HeroScene() {
  return (
    <Canvas
      camera={{ position: [0, 0, 6.5], fov: 45 }}
      gl={{ antialias: true, alpha: true }}
      dpr={[1, 2]}
    >
      <color attach="background" args={["#05060a"]} />
      <fog attach="fog" args={["#05060a", 8, 22]} />
      <ambientLight intensity={0.35} />
      <pointLight position={[6, 4, 4]} color="#ff8a3d" intensity={2.2} />
      <pointLight position={[-6, -3, 2]} color="#5cf0ff" intensity={1.6} />
      <Suspense fallback={null}>
        <Orb />
        <Ring radius={3.2} tilt={0.4} color="#ffb37a" />
        <Ring radius={3.6} tilt={-0.3} color="#7c5cff" />
        <Sparkles count={120} scale={[10, 6, 6]} size={2} speed={0.4} color="#ffd66a" />
        <Stars />
      </Suspense>
    </Canvas>
  );
}

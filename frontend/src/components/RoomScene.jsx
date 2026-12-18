import React, { Component, Suspense, useEffect, useMemo } from 'react'
import { Canvas } from '@react-three/fiber'
import { Html, Line, OrbitControls, useGLTF } from '@react-three/drei'
import * as THREE from 'three'

class ModelErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, message: '' }
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, message: error?.message || 'Failed to load 3D model.' }
  }

  componentDidUpdate(prevProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, message: '' })
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <Html center>
          <div className="max-w-sm rounded-xl border border-rose-500/40 bg-slate-900/95 px-4 py-3 text-center text-sm text-rose-200 shadow-xl backdrop-blur">
            <p className="font-semibold text-rose-400">3D Mesh Load Error</p>
            <p className="mt-1 text-xs text-slate-300">{this.state.message}</p>
          </div>
        </Html>
      )
    }
    return this.props.children
  }
}

function RoomMesh({ url, measureMode, onSelectPoint }) {
  const { scene } = useGLTF(url)

  const clonedScene = useMemo(() => {
    const clone = scene.clone(true)
    clone.traverse((child) => {
      if (child.isMesh && child.material) {
        const mat = child.material.clone()
        mat.side = THREE.DoubleSide
        if (child.geometry?.attributes?.color) {
          mat.vertexColors = true
        }
        child.material = mat
      }
    })
    return clone
  }, [scene])

  useEffect(() => {
    return () => {
      clonedScene.traverse((child) => {
        if (child.isMesh && child.material) {
          child.material.dispose()
        }
      })
    }
  }, [clonedScene])

  const handleClick = (event) => {
    if (!measureMode) return
    if (event.delta > 4) return
    event.stopPropagation()
    onSelectPoint(event.point.clone())
  }

  return (
    <primitive
      object={clonedScene}
      onClick={handleClick}
    />
  )
}

function SelectedBoundingBox({ bbox }) {
  if (!bbox?.min_bound || !bbox?.max_bound) return null
  const [minX, minY, minZ] = bbox.min_bound
  const [maxX, maxY, maxZ] = bbox.max_bound
  const size = [
    Math.max(0.02, maxX - minX),
    Math.max(0.02, maxY - minY),
    Math.max(0.02, maxZ - minZ),
  ]
  const center = [
    (minX + maxX) / 2,
    (minY + maxY) / 2,
    (minZ + maxZ) / 2,
  ]

  return (
    <mesh position={center}>
      <boxGeometry args={size} />
      <meshBasicMaterial color="#38bdf8" wireframe transparent opacity={0.85} />
    </mesh>
  )
}

function MeasurementOverlay({ points }) {
  if (!points.length) return null

  const p1 = points[0]
  const p2 = points[1]
  const distance = p1 && p2 ? p1.distanceTo(p2) : null
  const midpoint =
    p1 && p2
      ? new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5)
      : null

  return (
    <group>
      {points.map((pt, index) => (
        <mesh key={index} position={[pt.x, pt.y, pt.z]}>
          <sphereGeometry args={[0.035, 20, 20]} />
          <meshStandardMaterial
            color="#38bdf8"
            emissive="#0284c7"
            emissiveIntensity={0.8}
          />
        </mesh>
      ))}

      {p1 && p2 && (
        <>
          <Line
            points={[
              [p1.x, p1.y, p1.z],
              [p2.x, p2.y, p2.z],
            ]}
            color="#38bdf8"
            lineWidth={2.5}
          />
          {midpoint && distance !== null && (
            <Html position={[midpoint.x, midpoint.y + 0.08, midpoint.z]} center>
              <div className="pointer-events-none whitespace-nowrap rounded-full border border-sky-400/50 bg-slate-950/90 px-2.5 py-1 text-xs font-semibold text-sky-300 shadow-lg">
                {distance.toFixed(3)} m
              </div>
            </Html>
          )}
        </>
      )}
    </group>
  )
}

export default function RoomScene({
  glbUrl,
  measureMode,
  measurePoints,
  onSelectMeasurePoint,
  selectedObject,
}) {
  return (
    <div className={`h-full w-full ${measureMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'}`}>
      <Canvas
        camera={{ position: [0, 1.4, 2.8], fov: 55, near: 0.05, far: 100 }}
        dpr={[1, 2]}
      >
        <color attach="background" args={['#020617']} />
        <ambientLight intensity={0.85} />
        <directionalLight position={[5, 8, 5]} intensity={1.1} />
        <directionalLight position={[-5, 4, -5]} intensity={0.5} />

        <gridHelper args={[20, 20, '#334155', '#1e293b']} position={[0, -1.2, 0]} />

        {glbUrl && (
          <ModelErrorBoundary resetKey={glbUrl}>
            <Suspense
              fallback={
                <Html center>
                  <div className="rounded-lg border border-slate-700 bg-slate-900/90 px-4 py-2 text-xs text-slate-300 shadow-lg">
                    Loading 3D mesh...
                  </div>
                </Html>
              }
            >
              <RoomMesh
                url={glbUrl}
                measureMode={measureMode}
                onSelectPoint={onSelectMeasurePoint}
              />
            </Suspense>
          </ModelErrorBoundary>
        )}

        <SelectedBoundingBox bbox={selectedObject?.bbox_3d} />
        <MeasurementOverlay points={measurePoints} />

        <OrbitControls makeDefault enableDamping dampingFactor={0.08} />
      </Canvas>
    </div>
  )
}

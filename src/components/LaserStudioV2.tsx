import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  FolderOutput,
  Layers,
  OctagonAlert,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Upload,
  Wrench,
} from 'lucide-react';
import type { OrderItem, PublicSettings, UserRole } from '../types';
import { withUrlBase } from '../utils/urlBase';

export type MachineType =
  | 'diode_grbl'
  | 'grblhal_net'
  | 'co2_lightburn'
  | 'xtool_export'
  | 'fiber_galvo'
  | 'virtual_sim';

export interface MachineProfile {
  id: string;
  name: string;
  brand: string;
  machineType: MachineType;
  bedWidthMm: number;
  bedHeightMm: number;
  originCorner: 'bottom-left' | 'top-left';
  wattageW: number;
  sMaxCeiling: number;
  pointerMaxS: number;
  maxFeedMmMin: number;
  requiresHoming: boolean;
  bridgeUrl?: string;
  watchFolderPath?: string;
  isDefault: boolean;
}

export interface MaterialPreset {
  id: string;
  name: string;
  woodToneId?: string;
  machineType: MachineType;
  mode: 'raster' | 'vector_engrave' | 'cut';
  speedMmMin: number;
  powerPct: number;
  passes: number;
  dpi: number;
  airAssist: boolean;
  lineIntervalMm: number;
  overscanMm: number;
  ditherMode: string;
}

export interface JigSlot {
  id: string;
  name: string;
  shape: 'rect' | 'ellipse';
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  compatibleShapes: string[];
  enabled: boolean;
}

export interface JigCalibrationPoint {
  refX: number;
  refY: number;
  measuredX: number;
  measuredY: number;
}

export interface AffineMatrix2D {
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
}

export interface JigProfile {
  id: string;
  name: string;
  machineId?: string;
  plateWidthMm: number;
  plateHeightMm: number;
  calibrationPoints: JigCalibrationPoint[];
  affineMatrix: AffineMatrix2D;
  slots: JigSlot[];
  isDefault: boolean;
}

export interface LaserSlotAssignment {
  slotId: string;
  slotName: string;
  orderId: string;
  queueNo: string;
  customerName: string;
  designId?: string;
  designLabel?: string;
  woodShape: string;
  rotate90: boolean;
  widthMm: number;
  heightMm: number;
}

interface GcodePreflightReport {
  passed: boolean;
  lineCount: number;
  motionLines: number;
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  maxPowerS: number;
  effectiveSMaxCeiling: number;
  maxFeed: number;
  estimatedSeconds: number;
  usesDynamicM4: boolean;
  violations: Array<{
    code: string;
    severity: 'error' | 'warning';
    line: number;
    command?: string;
    message: string;
  }>;
}

interface VirtualGrblStatus {
  machineId: string;
  state: string;
  connected: boolean;
  homed: boolean;
  framed: boolean;
  position: { x: number; y: number };
  laserPowerS: number;
  progressPct: number;
  currentLine: number;
  totalLines: number;
  firmwareSettings: Record<number, number>;
  firmwareCheck: {
    ok: boolean;
    effectiveSMax: number;
    laserModeEnabled: boolean;
    violations: Array<{ code: string; message: string }>;
  } | null;
  lastError: string | null;
  txLog: string[];
}

interface LaserJobRow {
  id: string;
  machineId: string;
  driverType: string;
  status: string;
  operatorUsername?: string;
  slotAssignments: LaserSlotAssignment[];
  createdAt: string;
  abortReason?: string;
}

interface LaserStudioV2Props {
  orders: OrderItem[];
  settings: PublicSettings | null;
  userRole?: UserRole;
  onShowToast: (msg: string) => void;
}

const STATE_BADGE: Record<string, string> = {
  DISCONNECTED: 'bg-stone-200 text-stone-700',
  IDLE: 'bg-emerald-100 text-emerald-800',
  HOMING: 'bg-blue-100 text-blue-800',
  FRAMING: 'bg-indigo-100 text-indigo-800',
  ARMED: 'bg-amber-100 text-amber-900',
  RUNNING: 'bg-amber-600 text-white animate-pulse',
  PAUSED: 'bg-yellow-100 text-yellow-800',
  COMPLETED: 'bg-emerald-600 text-white',
  ALARM: 'bg-rose-600 text-white',
  ESTOP: 'bg-red-700 text-white',
};

export function LaserStudioV2({ orders, userRole = 'owner', onShowToast }: LaserStudioV2Props) {
  const canOperateLaser = userRole === 'owner' || userRole === 'operator';
  const isOwner = userRole === 'owner';

  const [machines, setMachines] = useState<MachineProfile[]>([]);
  const [materials, setMaterials] = useState<MaterialPreset[]>([]);
  const [jigs, setJigs] = useState<JigProfile[]>([]);
  const [jobs, setJobs] = useState<LaserJobRow[]>([]);

  const [selectedMachineId, setSelectedMachineId] = useState<string>('');
  const [selectedJigId, setSelectedJigId] = useState<string>('');
  const [selectedMaterialId, setSelectedMaterialId] = useState<string>('');

  const [assignments, setAssignments] = useState<LaserSlotAssignment[]>([]);
  const [preflight, setPreflight] = useState<GcodePreflightReport | null>(null);
  const [compiledGcode, setCompiledGcode] = useState<string>('');
  const [framingGcode, setFramingGcode] = useState<string>('');

  const [simStatus, setSimStatus] = useState<VirtualGrblStatus | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [checkGoggles, setCheckGoggles] = useState(false);
  const [checkExhaust, setCheckExhaust] = useState(false);
  const [checkEnclosure, setCheckEnclosure] = useState(false);
  const [checkMaterialPlaced, setCheckMaterialPlaced] = useState(false);
  const allSafetyChecked = checkGoggles && checkExhaust && checkEnclosure && checkMaterialPlaced;

  const [showProfileModal, setShowProfileModal] = useState<'none' | 'machine' | 'material' | 'jig'>('none');
  const [svgImportText, setSvgImportText] = useState('');
  const [calPoints, setCalPoints] = useState<JigCalibrationPoint[]>([
    { refX: 0, refY: 0, measuredX: 0, measuredY: 0 },
    { refX: 200, refY: 0, measuredX: 200, measuredY: 0 },
  ]);
  const [newSlotName, setNewSlotName] = useState('ช่องใหม่');
  const [newSlotX, setNewSlotX] = useState(20);
  const [newSlotY, setNewSlotY] = useState(20);
  const [newSlotW, setNewSlotW] = useState(50);
  const [newSlotH, setNewSlotH] = useState(30);
  const [newSlotShape, setNewSlotShape] = useState<'rect' | 'ellipse'>('rect');

  const [machForm, setMachForm] = useState({
    id: '',
    name: '',
    brand: 'AlgoLaser',
    machineType: 'diode_grbl' as MachineType,
    bedWidthMm: 400,
    bedHeightMm: 400,
    wattageW: 5,
    sMaxCeiling: 800,
    pointerMaxS: 15,
    maxFeedMmMin: 6000,
    watchFolderPath: '',
  });

  const [matForm, setMatForm] = useState({
    id: '',
    name: '',
    machineType: 'diode_grbl' as MachineType,
    speedMmMin: 2000,
    powerPct: 70,
    passes: 1,
    dpi: 254,
    airAssist: false,
    overscanMm: 2,
  });

  const activeMachine = useMemo(
    () => machines.find((m) => m.id === selectedMachineId) || machines[0] || null,
    [machines, selectedMachineId],
  );
  const activeJig = useMemo(
    () => jigs.find((j) => j.id === selectedJigId) || jigs[0] || null,
    [jigs, selectedJigId],
  );
  const activeMaterial = useMemo(
    () => materials.find((m) => m.id === selectedMaterialId) || materials[0] || null,
    [materials, selectedMaterialId],
  );

  const fetchProfilesAndJobs = useCallback(async () => {
    try {
      const [profResp, jobsResp] = await Promise.all([
        fetch(withUrlBase('/api/laser/profiles')),
        fetch(withUrlBase('/api/laser/jobs')),
      ]);
      if (profResp.ok) {
        const data = (await profResp.json()) as {
          machines: MachineProfile[];
          materials: MaterialPreset[];
          jigs: JigProfile[];
        };
        setMachines(data.machines || []);
        setMaterials(data.materials || []);
        setJigs(data.jigs || []);
        if (!selectedMachineId && data.machines?.length) {
          setSelectedMachineId(data.machines[0].id);
        }
        if (!selectedJigId && data.jigs?.length) {
          setSelectedJigId(data.jigs[0].id);
        }
        if (!selectedMaterialId && data.materials?.length) {
          setSelectedMaterialId(data.materials[0].id);
        }
      }
      if (jobsResp.ok) {
        const jData = (await jobsResp.json()) as { jobs: LaserJobRow[] };
        setJobs(jData.jobs || []);
      }
    } catch {
      // ignore initial fetch errors
    }
  }, [selectedMachineId, selectedJigId, selectedMaterialId]);

  useEffect(() => {
    void fetchProfilesAndJobs();
  }, [fetchProfilesAndJobs]);

  const pollSimStatus = useCallback(async () => {
    if (!activeMachine) return;
    try {
      const resp = await fetch(withUrlBase(`/api/laser/sim/${encodeURIComponent(activeMachine.id)}/status`));
      if (resp.ok) {
        const data = (await resp.json()) as { status: VirtualGrblStatus };
        setSimStatus(data.status);
      }
    } catch {
      // ignore
    }
  }, [activeMachine]);

  useEffect(() => {
    void pollSimStatus();
  }, [pollSimStatus]);

  useEffect(() => {
    if (!simStatus || (simStatus.state !== 'RUNNING' && simStatus.state !== 'FRAMING')) return;
    const t = setInterval(() => {
      void pollSimStatus();
    }, 150);
    return () => clearInterval(t);
  }, [simStatus?.state, pollSimStatus]);

  const handleEstop = useCallback(async () => {
    if (!activeMachine || !canOperateLaser) return;
    try {
      const resp = await fetch(withUrlBase(`/api/laser/sim/${encodeURIComponent(activeMachine.id)}/estop`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Operator pressed E-STOP / Esc' }),
      });
      const data = await resp.json();
      if (resp.ok && data.status) {
        setSimStatus(data.status);
        onShowToast('E-STOP ทำงานแล้ว: หยุดหัวเลเซอร์ (M5 S0 + 0x18) ทันที');
        void fetchProfilesAndJobs();
      }
    } catch {
      onShowToast('ส่งคำสั่ง E-STOP ไม่สำเร็จ');
    }
  }, [activeMachine, canOperateLaser, fetchProfilesAndJobs, onShowToast]);

  // Global Esc shortcut for E-STOP while working
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && simStatus && (simStatus.state === 'RUNNING' || simStatus.state === 'FRAMING')) {
        e.preventDefault();
        void handleEstop();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [simStatus, handleEstop]);

  const pendingOrders = useMemo(
    () => orders.filter((o) => o.status === 'pending'),
    [orders],
  );

  const assignmentBySlot = useMemo(() => {
    const m = new Map<string, LaserSlotAssignment>();
    for (const a of assignments) m.set(a.slotId, a);
    return m;
  }, [assignments]);

  const handleAutoNest = async () => {
    if (!activeJig) return;
    setBusyAction('nest');
    try {
      const resp = await fetch(withUrlBase('/api/laser/auto-nest'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jigId: activeJig.id,
          existingOccupiedSlots: assignments.map((a) => a.slotId),
          onlyPending: true,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Auto-Nest ไม่สำเร็จ');
      const next = [...assignments, ...(data.assignments || [])];
      setAssignments(next);
      setPreflight(null);
      onShowToast(
        `จัดลงจิ๊กอัตโนมัติ ${data.assignments?.length || 0} ช่อง (รอคิวอีก ${data.unassigned?.length || 0} ชิ้น)`,
      );
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Auto-Nest ไม่สำเร็จ');
    } finally {
      setBusyAction(null);
    }
  };

  const handleManualAssignOrder = (order: OrderItem, slotId: string) => {
    if (!activeJig) return;
    const slot = activeJig.slots.find((s) => s.id === slotId);
    if (!slot) return;
    const nextItem: LaserSlotAssignment = {
      slotId: slot.id,
      slotName: slot.name,
      orderId: order.id,
      queueNo: order.queueNo,
      customerName: order.customerName,
      designId: order.designs?.[0]?.id,
      designLabel: order.designs?.[0]?.label,
      woodShape: order.woodShape,
      rotate90: slot.w > slot.h && !order.woodShape.includes('กลม') && !order.woodShape.includes('ที่รองแก้ว'),
      widthMm: slot.w,
      heightMm: slot.h,
    };
    setAssignments((prev) => [...prev.filter((a) => a.slotId !== slot.id), nextItem]);
    setPreflight(null);
  };

  const handleRunPreflight = async () => {
    if (!activeMachine || !activeJig || !activeMaterial) return;
    setBusyAction('compile');
    try {
      const resp = await fetch(withUrlBase('/api/laser/compile'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          machineId: activeMachine.id,
          jigId: activeJig.id,
          materialId: activeMaterial.id,
          assignments,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Pre-Flight Check ไม่สำเร็จ');
      setPreflight(data.preflight);
      setCompiledGcode(data.gcode || '');
      setFramingGcode(data.framingGcode || '');
      onShowToast(
        data.preflight?.passed
          ? 'Pre-Flight ปลอดภัย 100% พร้อมทดสอบ/ส่งออก'
          : 'ตรวจพบข้อจำกัดความปลอดภัย กรุณาตรวจสอบรายการสีแดง',
      );
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Pre-Flight Check ไม่สำเร็จ');
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportLbrn2 = async (sendToWatchFolder: boolean) => {
    if (!activeMachine || !activeJig || !activeMaterial) return;
    setBusyAction('lbrn2');
    try {
      const resp = await fetch(withUrlBase('/api/laser/export/lbrn2'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          machineId: activeMachine.id,
          jigId: activeJig.id,
          materialId: activeMaterial.id,
          assignments,
          includeJigFrame: true,
          sendToWatchFolder,
        }),
      });
      if (sendToWatchFolder) {
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || 'ส่งเข้า Watch Folder ไม่สำเร็จ');
        onShowToast(`ส่งไฟล์ ${data.filename} เข้า Watch Folder สำเร็จ`);
        void fetchProfilesAndJobs();
        return;
      }
      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.error || 'ส่งออก .lbrn2 ไม่สำเร็จ');
      }
      const xml = await resp.text();
      const blob = new Blob([xml], { type: 'application/xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `woodlaser-${activeJig.id}.lbrn2`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onShowToast('ดาวน์โหลดไฟล์โปรเจกต์ LightBurn (.lbrn2) เรียบร้อยแล้ว');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'ส่งออก .lbrn2 ไม่สำเร็จ');
    } finally {
      setBusyAction(null);
    }
  };

  const callSimEndpoint = async (action: string, body?: Record<string, unknown>) => {
    if (!activeMachine) return;
    setBusyAction(`sim-${action}`);
    try {
      const resp = await fetch(withUrlBase(`/api/laser/sim/${encodeURIComponent(activeMachine.id)}/${action}`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || `คำสั่ง ${action} ไม่สำเร็จ`);
      if (data.status) setSimStatus(data.status);
      if (action === 'run') {
        onShowToast('เริ่มรัน Virtual GRBL Dry-Run แล้ว');
        void fetchProfilesAndJobs();
      } else if (action === 'frame') {
        onShowToast('ทดสอบ Framing Preview เสร็จสิ้น');
      }
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'คำสั่ง Simulator ล้มเหลว');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveMachine = async () => {
    try {
      const resp = await fetch(withUrlBase('/api/laser/machines'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(machForm),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'บันทึกเครื่องไม่สำเร็จ');
      onShowToast(`บันทึกเครื่อง "${data.machine.name}" แล้ว`);
      setShowProfileModal('none');
      await fetchProfilesAndJobs();
      setSelectedMachineId(data.machine.id);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'บันทึกเครื่องไม่สำเร็จ');
    }
  };

  const handleSaveMaterial = async () => {
    try {
      const resp = await fetch(withUrlBase('/api/laser/materials'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(matForm),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'บันทึกวัสดุไม่สำเร็จ');
      onShowToast(`บันทึกค่าวัสดุ "${data.material.name}" แล้ว`);
      setShowProfileModal('none');
      await fetchProfilesAndJobs();
      setSelectedMaterialId(data.material.id);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'บันทึกวัสดุไม่สำเร็จ');
    }
  };

  const handleImportSvgToJig = async () => {
    if (!activeJig || !svgImportText.trim()) return;
    try {
      const resp = await fetch(withUrlBase('/api/laser/jigs/import-svg'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ svgText: svgImportText }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'นำเข้า SVG ไม่สำเร็จ');
      const saveResp = await fetch(withUrlBase('/api/laser/jigs'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...activeJig,
          slots: data.slots,
          referenceSvg: svgImportText,
        }),
      });
      if (!saveResp.ok) throw new Error('บันทึกช่องจิ๊กจาก SVG ไม่สำเร็จ');
      onShowToast(`นำเข้า ${data.slots.length} ช่องจาก SVG สำเร็จ`);
      await fetchProfilesAndJobs();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'นำเข้า SVG ไม่สำเร็จ');
    }
  };

  const handleAddCustomSlot = async () => {
    if (!activeJig) return;
    const slot: JigSlot = {
      id: `slot_${Date.now().toString(36)}`,
      name: newSlotName.trim() || 'ช่องใหม่',
      shape: newSlotShape,
      x: Number(newSlotX) || 10,
      y: Number(newSlotY) || 10,
      w: Number(newSlotW) || 40,
      h: Number(newSlotH) || 40,
      rotation: 0,
      compatibleShapes: [],
      enabled: true,
    };
    const resp = await fetch(withUrlBase('/api/laser/jigs'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...activeJig,
        slots: [...activeJig.slots, slot],
      }),
    });
    if (resp.ok) {
      onShowToast(`เพิ่มช่อง "${slot.name}" ลงจิ๊กแล้ว`);
      await fetchProfilesAndJobs();
    }
  };

  const handleApplyCalibration = async () => {
    if (!activeJig) return;
    const resp = await fetch(withUrlBase('/api/laser/jigs'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...activeJig,
        calibrationPoints: calPoints,
      }),
    });
    if (resp.ok) {
      onShowToast('บันทึกจุด Calibration & คำนวณ Affine Matrix ใหม่แล้ว');
      await fetchProfilesAndJobs();
    }
  };

  const bedW = activeMachine?.bedWidthMm || 400;
  const bedH = activeMachine?.bedHeightMm || 400;

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-stone-100">
      {/* Persistent Safety & Machine Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-300 bg-stone-900 px-4 py-2 text-white">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs">
            <Cpu className="h-4 w-4 text-amber-400" />
            <select
              value={activeMachine?.id || ''}
              onChange={(e) => {
                setSelectedMachineId(e.target.value);
                setPreflight(null);
              }}
              className="rounded-lg border border-stone-700 bg-stone-800 px-2.5 py-1 text-xs font-semibold text-white outline-none focus:border-amber-500"
            >
              {machines.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.bedWidthMm}×{m.bedHeightMm}mm)
                </option>
              ))}
            </select>
            {isOwner && (
              <button
                type="button"
                onClick={() => {
                  setMachForm({
                    id: '',
                    name: '',
                    brand: 'AlgoLaser',
                    machineType: 'diode_grbl',
                    bedWidthMm: 400,
                    bedHeightMm: 400,
                    wattageW: 5,
                    sMaxCeiling: 800,
                    pointerMaxS: 15,
                    maxFeedMmMin: 6000,
                    watchFolderPath: '',
                  });
                  setShowProfileModal('machine');
                }}
                className="rounded-lg border border-stone-700 bg-stone-800 px-2 py-1 text-[11px] hover:bg-stone-700"
                title="จัดการโปรไฟล์เครื่องเลเซอร์ (Owner เท่านั้น)"
              >
                + เครื่อง
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <Layers className="h-4 w-4 text-sky-400" />
            <select
              value={activeJig?.id || ''}
              onChange={(e) => {
                setSelectedJigId(e.target.value);
                setAssignments([]);
                setPreflight(null);
              }}
              className="rounded-lg border border-stone-700 bg-stone-800 px-2.5 py-1 text-xs font-semibold text-white outline-none focus:border-amber-500"
            >
              {jigs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.name} ({j.slots.length} ช่อง)
                </option>
              ))}
            </select>
            {(isOwner || userRole === 'staff') && (
              <button
                type="button"
                onClick={() => setShowProfileModal('jig')}
                className="rounded-lg border border-stone-700 bg-stone-800 px-2 py-1 text-[11px] hover:bg-stone-700"
              >
                <Wrench className="inline h-3 w-3 mr-1" />
                ตั้งค่าจิ๊ก
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <Sliders className="h-4 w-4 text-emerald-400" />
            <select
              value={activeMaterial?.id || ''}
              onChange={(e) => {
                setSelectedMaterialId(e.target.value);
                setPreflight(null);
              }}
              className="rounded-lg border border-stone-700 bg-stone-800 px-2.5 py-1 text-xs font-semibold text-white outline-none focus:border-amber-500"
            >
              {materials.map((mat) => (
                <option key={mat.id} value={mat.id}>
                  {mat.name} ({mat.powerPct}% @ F{mat.speedMmMin})
                </option>
              ))}
            </select>
            {(isOwner || userRole === 'staff') && (
              <button
                type="button"
                onClick={() => {
                  setMatForm({
                    id: '',
                    name: '',
                    machineType: activeMachine?.machineType || 'diode_grbl',
                    speedMmMin: 2000,
                    powerPct: 70,
                    passes: 1,
                    dpi: 254,
                    airAssist: false,
                    overscanMm: 2,
                  });
                  setShowProfileModal('material');
                }}
                className="rounded-lg border border-stone-700 bg-stone-800 px-2 py-1 text-[11px] hover:bg-stone-700"
              >
                + วัสดุ
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
              STATE_BADGE[simStatus?.state || 'DISCONNECTED'] || 'bg-stone-700 text-white'
            }`}
          >
            {simStatus?.state || 'DISCONNECTED'}
          </span>
          {canOperateLaser && (
            <button
              type="button"
              onClick={handleEstop}
              className="flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-extrabold text-white shadow-sm ring-2 ring-red-400 hover:bg-red-500 active:scale-95"
              title="หยุดฉุกเฉินทันที (Esc)"
            >
              <OctagonAlert className="h-4 w-4" />
              E-STOP (Esc)
            </button>
          )}
        </div>
      </div>

      {/* Main 3-Column Workbench */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left: Auto-Nesting & Pending Queue */}
        <aside className="flex w-80 shrink-0 flex-col border-r border-stone-200 bg-white">
          <div className="border-b border-stone-200 bg-amber-50/80 p-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold text-stone-900">จัดคิวลงช่องจิ๊ก ({assignments.length} / {activeJig?.slots.length || 0})</h3>
              <button
                type="button"
                onClick={() => {
                  setAssignments([]);
                  setPreflight(null);
                }}
                className="text-[11px] font-semibold text-rose-700 hover:underline"
              >
                ล้างทั้งหมด
              </button>
            </div>
            <button
              type="button"
              disabled={busyAction === 'nest' || !activeJig}
              onClick={handleAutoNest}
              className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl bg-amber-700 px-3 py-2 text-xs font-bold text-white shadow-xs hover:bg-amber-800 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              Auto-Nest คิวรอทำลงจิ๊กอัตโนมัติ
            </button>
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto p-3 text-xs">
            <p className="text-[11px] font-bold text-stone-500">
              คิวรอทำ ({pendingOrders.length} ออเดอร์)
            </p>
            {pendingOrders.length === 0 ? (
              <div className="rounded-xl border border-dashed border-stone-300 p-4 text-center text-[11px] text-stone-500">
                ยังไม่มีออเดอร์สถานะรอทำ (Pending)
              </div>
            ) : (
              pendingOrders.map((order) => {
                const placed = assignments.filter((a) => a.orderId === order.id);
                return (
                  <div
                    key={order.id}
                    className={`rounded-xl border p-2.5 ${
                      placed.length > 0 ? 'border-emerald-300 bg-emerald-50/50' : 'border-stone-200 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded bg-stone-900 px-1.5 py-0.5 font-mono text-[11px] font-bold text-white">
                        {order.queueNo}
                      </span>
                      <span className="truncate font-bold text-stone-800">{order.customerName}</span>
                    </div>
                    <p className="mt-1 text-[11px] text-stone-600">{order.woodShape} × {order.quantity}</p>
                    {placed.length > 0 && (
                      <p className="mt-1 text-[11px] font-bold text-emerald-700">
                        วางแล้วในช่อง: {placed.map((p) => p.slotId).join(', ')}
                      </p>
                    )}
                    {activeJig && activeJig.slots.length > 0 && (
                      <div className="mt-2 flex items-center gap-1">
                        <select
                          defaultValue=""
                          onChange={(e) => {
                            if (e.target.value) handleManualAssignOrder(order, e.target.value);
                            e.target.value = '';
                          }}
                          className="w-full rounded-lg border border-stone-300 bg-stone-50 px-2 py-1 text-[11px]"
                        >
                          <option value="">+ วางลงช่อง...</option>
                          {activeJig.slots.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.id} — {s.name} ({s.w}×{s.h}mm)
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Center: Interactive Bed + Dynamic Jig Plate Visualizer */}
        <main className="flex flex-1 flex-col overflow-hidden bg-stone-950 p-4">
          <div className="mb-2 flex items-center justify-between text-xs text-stone-300">
            <span>
              พื้นที่เครื่อง: <strong className="text-white">{bedW}×{bedH} mm</strong> | จิ๊ก:{' '}
              <strong className="text-amber-300">{activeJig?.plateWidthMm || 0}×{activeJig?.plateHeightMm || 0} mm</strong>
            </span>
            {simStatus && (
              <span className="font-mono text-[11px] text-sky-300">
                หัวเลเซอร์: X={simStatus.position.x.toFixed(1)} Y={simStatus.position.y.toFixed(1)} | S={simStatus.laserPowerS}
              </span>
            )}
          </div>

          <div className="relative flex flex-1 items-center justify-center overflow-hidden rounded-2xl border border-stone-800 bg-stone-900 p-4">
            <svg
              viewBox={`-10 -10 ${bedW + 20} ${bedH + 20}`}
              className="max-h-full max-w-full select-none"
            >
              {/* Machine Bed */}
              <rect
                x={0}
                y={0}
                width={bedW}
                height={bedH}
                fill="#1c1917"
                stroke="#44403c"
                strokeWidth={1.5}
              />

              {/* Jig Plate */}
              {activeJig && (
                <rect
                  x={0}
                  y={0}
                  width={activeJig.plateWidthMm}
                  height={activeJig.plateHeightMm}
                  fill="#292524"
                  stroke="#d97706"
                  strokeDasharray="4 3"
                  strokeWidth={1}
                />
              )}

              {/* Jig Slots */}
              {activeJig?.slots.map((slot) => {
                const assigned = assignmentBySlot.get(slot.id);
                const fill = assigned ? '#065f46' : '#3f3f46';
                const stroke = assigned ? '#34d399' : '#a1a1aa';
                const cx = slot.x + slot.w / 2;
                const cy = slot.y + slot.h / 2;
                return (
                  <g key={slot.id}>
                    {slot.shape === 'ellipse' ? (
                      <ellipse
                        cx={cx}
                        cy={cy}
                        rx={slot.w / 2}
                        ry={slot.h / 2}
                        fill={fill}
                        fillOpacity={0.65}
                        stroke={stroke}
                        strokeWidth={1.2}
                      />
                    ) : (
                      <rect
                        x={slot.x}
                        y={slot.y}
                        width={slot.w}
                        height={slot.h}
                        rx={2}
                        fill={fill}
                        fillOpacity={0.65}
                        stroke={stroke}
                        strokeWidth={1.2}
                      />
                    )}
                    <text
                      x={cx}
                      y={cy - (assigned ? 3 : 0)}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={assigned ? 8 : 6}
                      fontWeight="bold"
                      fill="#ffffff"
                    >
                      {assigned ? assigned.queueNo : slot.id}
                    </text>
                    {assigned && (
                      <text
                        x={cx}
                        y={cy + 7}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontSize={5}
                        fill="#a7f3d0"
                      >
                        {assigned.customerName.slice(0, 14)}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Pre-flight Bounding Box */}
              {preflight && preflight.motionLines > 0 && (
                <rect
                  x={preflight.bounds.minX}
                  y={preflight.bounds.minY}
                  width={Math.max(1, preflight.bounds.maxX - preflight.bounds.minX)}
                  height={Math.max(1, preflight.bounds.maxY - preflight.bounds.minY)}
                  fill="none"
                  stroke={preflight.passed ? '#38bdf8' : '#ef4444'}
                  strokeDasharray="3 2"
                  strokeWidth={1}
                />
              )}

              {/* Live Laser Head Crosshair */}
              {simStatus && simStatus.connected && (
                <g transform={`translate(${simStatus.position.x}, ${simStatus.position.y})`}>
                  <circle
                    r={simStatus.laserPowerS > 0 ? 5 : 4}
                    fill={simStatus.laserPowerS > 0 ? '#ef4444' : '#38bdf8'}
                    fillOpacity={simStatus.laserPowerS > 0 ? 0.85 : 0.4}
                    stroke="#ffffff"
                    strokeWidth={0.8}
                  />
                  <line x1={-9} y1={0} x2={9} y2={0} stroke="#facc15" strokeWidth={0.7} />
                  <line x1={0} y1={-9} x2={0} y2={9} stroke="#facc15" strokeWidth={0.7} />
                </g>
              )}
            </svg>
          </div>
        </main>

        {/* Right: Safety Pre-Flight, LightBurn Export & Virtual GRBL Console */}
        <aside className="flex w-96 shrink-0 flex-col overflow-y-auto border-l border-stone-200 bg-white p-3.5 text-xs space-y-4">
          {/* Section 1: Pre-Flight Safety Analyzer */}
          <section className="rounded-xl border border-stone-200 p-3">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 font-extrabold text-stone-900">
                <ShieldCheck className="h-4 w-4 text-emerald-700" />
                1. ตรวจความปลอดภัย Pre-Flight
              </h3>
              <button
                type="button"
                disabled={busyAction === 'compile' || assignments.length === 0}
                onClick={handleRunPreflight}
                className="rounded-lg bg-stone-900 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-stone-800 disabled:opacity-40"
              >
                {busyAction === 'compile' ? 'กำลังตรวจ...' : 'สแกน G-Code'}
              </button>
            </div>

            {preflight ? (
              <div className="mt-2.5 space-y-2">
                <div
                  className={`flex items-center gap-1.5 rounded-lg p-2 font-bold ${
                    preflight.passed ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'
                  }`}
                >
                  {preflight.passed ? <CheckCircle2 className="h-4 w-4" /> : <ShieldAlert className="h-4 w-4" />}
                  {preflight.passed ? 'ผ่านเกณฑ์ความปลอดภัย (M4 Dynamic + Soft Limits)' : 'ไม่ผ่านเกณฑ์ (Hard Blocked)'}
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-[11px] text-stone-700">
                  <div className="rounded bg-stone-50 p-1.5">
                    Max Power: <strong>S{preflight.maxPowerS}</strong> / {preflight.effectiveSMaxCeiling}
                  </div>
                  <div className="rounded bg-stone-50 p-1.5">
                    เวลาประมาณ: <strong>{preflight.estimatedSeconds}s</strong> ({preflight.lineCount} บรรทัด)
                  </div>
                  <div className="col-span-2 rounded bg-stone-50 p-1.5 font-mono text-[10px]">
                    กรอบพิกัด: X[{preflight.bounds.minX}..{preflight.bounds.maxX}] Y[{preflight.bounds.minY}..{preflight.bounds.maxY}]
                  </div>
                </div>
                {preflight.violations.length > 0 && (
                  <ul className="space-y-1 text-[11px]">
                    {preflight.violations.map((v, idx) => (
                      <li
                        key={idx}
                        className={`rounded p-1.5 ${v.severity === 'error' ? 'bg-rose-100 text-rose-900' : 'bg-amber-100 text-amber-900'}`}
                      >
                        <strong>[L{v.line}] {v.code}:</strong> {v.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <p className="mt-2 text-[11px] text-stone-500">วางงานลงจิ๊กแล้วกด "สแกน G-Code" เพื่อตรวจ Soft Limits และกำลังไฟ</p>
            )}
          </section>

          {/* Section 2: LightBurn .lbrn2 & Watch Folder */}
          <section className="rounded-xl border border-stone-200 p-3">
            <h3 className="flex items-center gap-1.5 font-extrabold text-stone-900">
              <Download className="h-4 w-4 text-amber-700" />
              2. ส่งออก LightBurn (.lbrn2) / Watch Folder
            </h3>
            <p className="mt-1 text-[11px] text-stone-500">
              รองรับ CO2 Ruida, Fiber Galvo, xTool และ LightBurn ฝัง Speed/Power/DPI ครบทุกช่อง
            </p>
            <div className="mt-2.5 flex flex-col gap-1.5">
              <button
                type="button"
                disabled={busyAction === 'lbrn2'}
                onClick={() => handleExportLbrn2(false)}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1.5 font-bold text-white hover:bg-amber-800 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                ดาวน์โหลดโปรเจกต์ .lbrn2
              </button>
              {activeMachine?.watchFolderPath && (
                <button
                  type="button"
                  disabled={busyAction === 'lbrn2'}
                  onClick={() => handleExportLbrn2(true)}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 font-bold text-amber-900 hover:bg-amber-100"
                >
                  <FolderOutput className="h-3.5 w-3.5" />
                  ส่งเข้า Watch Folder ทันที
                </button>
              )}
            </div>
          </section>

          {/* Section 3: Virtual GRBL Simulator (Phase 6.1 Safe Dry-Run) */}
          <section className="rounded-xl border border-stone-200 p-3">
            <h3 className="flex items-center gap-1.5 font-extrabold text-stone-900">
              <Play className="h-4 w-4 text-sky-700" />
              3. Virtual GRBL Simulator (ซ้อมยิง / เทสความปลอดภัย)
            </h3>

            {!canOperateLaser ? (
              <div className="mt-2 rounded-lg bg-amber-50 p-2 text-[11px] text-amber-900">
                สิทธิ์ <strong>{userRole}</strong> สามารถจัดคิวและส่งออกไฟล์ได้ แต่การสั่งควบคุมเครื่องจำกัดเฉพาะ <strong>owner</strong> หรือ <strong>operator</strong> เท่านั้น
              </div>
            ) : (
              <div className="mt-2.5 space-y-2">
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => callSimEndpoint('connect')}
                    className="rounded-lg border border-stone-300 bg-stone-50 py-1.5 font-bold hover:bg-stone-100"
                  >
                    1. Connect $$
                  </button>
                  <button
                    type="button"
                    onClick={() => callSimEndpoint('home')}
                    disabled={!simStatus?.connected}
                    className="rounded-lg border border-stone-300 bg-stone-50 py-1.5 font-bold hover:bg-stone-100 disabled:opacity-40"
                  >
                    2. Home ($H)
                  </button>
                  <button
                    type="button"
                    onClick={() => callSimEndpoint('frame', { jigId: activeJig?.id, assignments, framingGcode })}
                    disabled={!simStatus?.connected}
                    className="rounded-lg border border-stone-300 bg-stone-50 py-1.5 font-bold hover:bg-stone-100 disabled:opacity-40"
                  >
                    3. Frame กรอบ
                  </button>
                </div>

                {/* Mandatory Safety Checklist */}
                <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50/70 p-2 text-[11px]">
                  <p className="font-bold text-amber-950">เช็กลิสต์ความปลอดภัยหน้างาน (บังคับก่อนยิง):</p>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input type="checkbox" checked={checkGoggles} onChange={(e) => setCheckGoggles(e.target.checked)} />
                    สวมแว่นนิรภัยกันแสงเลเซอร์แล้ว
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input type="checkbox" checked={checkExhaust} onChange={(e) => setCheckExhaust(e.target.checked)} />
                    เปิดพัดลมดูดควัน / Air Assist แล้ว
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input type="checkbox" checked={checkEnclosure} onChange={(e) => setCheckEnclosure(e.target.checked)} />
                    ไม่มีวัสดุไวไฟขวางทางเดินหัวเลเซอร์
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={checkMaterialPlaced}
                      onChange={(e) => setCheckMaterialPlaced(e.target.checked)}
                    />
                    วางชิ้นงานตรงช่องจิ๊กและทดสอบ Frame แล้ว
                  </label>
                </div>

                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={!simStatus?.connected || !allSafetyChecked || simStatus?.state === 'RUNNING'}
                    onClick={() =>
                      callSimEndpoint('run', {
                        jigId: activeJig?.id,
                        materialId: activeMaterial?.id,
                        assignments,
                        gcode: compiledGcode || undefined,
                        safetyChecklistConfirmed: allSafetyChecked,
                      })
                    }
                    className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-700 py-2 font-bold text-white hover:bg-emerald-800 disabled:opacity-40"
                  >
                    <Play className="h-3.5 w-3.5" />
                    ARM & START DRY-RUN
                  </button>
                  {simStatus?.state === 'RUNNING' ? (
                    <button
                      type="button"
                      onClick={() => callSimEndpoint('pause')}
                      className="rounded-lg bg-amber-500 px-3 font-bold text-white hover:bg-amber-600"
                    >
                      <Pause className="h-4 w-4" />
                    </button>
                  ) : simStatus?.state === 'PAUSED' ? (
                    <button
                      type="button"
                      onClick={() => callSimEndpoint('resume')}
                      className="rounded-lg bg-sky-600 px-3 font-bold text-white hover:bg-sky-700"
                    >
                      <Play className="h-4 w-4" />
                    </button>
                  ) : null}
                </div>

                {simStatus && simStatus.totalLines > 0 && (
                  <div>
                    <div className="mb-1 flex justify-between text-[11px] font-semibold">
                      <span>ความคืบหน้า ({simStatus.currentLine}/{simStatus.totalLines})</span>
                      <span>{simStatus.progressPct}%</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-stone-200">
                      <div className="h-full bg-emerald-600 transition-all" style={{ width: `${simStatus.progressPct}%` }} />
                    </div>
                  </div>
                )}

                {simStatus?.lastError && (
                  <div className="flex items-start gap-1.5 rounded-lg bg-rose-50 p-2 text-[11px] text-rose-800">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{simStatus.lastError}</span>
                  </div>
                )}

                {/* Fault Injection Test Controls */}
                <div className="flex items-center justify-between gap-1 border-t border-stone-200 pt-2 text-[10px]">
                  <span className="text-stone-500">จำลองเหตุฉุกเฉิน:</span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => callSimEndpoint('fault', { fault: 'Door:0' })}
                      className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 font-semibold text-rose-700 hover:bg-rose-100"
                    >
                      Door:0
                    </button>
                    <button
                      type="button"
                      onClick={() => callSimEndpoint('fault', { fault: 'ALARM:1' })}
                      className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 font-semibold text-rose-700 hover:bg-rose-100"
                    >
                      ALARM:1
                    </button>
                    <button
                      type="button"
                      onClick={() => void pollSimStatus()}
                      className="rounded border border-stone-200 px-1.5 py-0.5 text-stone-600 hover:bg-stone-100"
                      title="รีเฟรชสถานะ"
                    >
                      <RefreshCw className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Section 4: Recent Laser Jobs Log */}
          <section className="rounded-xl border border-stone-200 p-3">
            <h3 className="font-extrabold text-stone-900">ประวัติงานยิงล่าสุด ({jobs.length})</h3>
            <div className="mt-2 max-h-36 space-y-1 overflow-y-auto text-[11px]">
              {jobs.length === 0 ? (
                <p className="text-stone-400">ยังไม่มีประวัติงานในระบบ</p>
              ) : (
                jobs.slice(0, 8).map((j) => (
                  <div key={j.id} className="flex items-center justify-between rounded bg-stone-50 px-2 py-1">
                    <span className="truncate font-mono text-[10px] text-stone-700">
                      {j.driverType} ({j.slotAssignments?.length || 0} ช่อง)
                    </span>
                    <span className="rounded bg-stone-200 px-1.5 py-0.5 text-[10px] font-bold text-stone-800">
                      {j.status}
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>
        </aside>
      </div>

      {/* Profile Management Modal */}
      {showProfileModal !== 'none' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-stone-200 pb-3">
              <h3 className="text-sm font-extrabold text-stone-900">
                {showProfileModal === 'machine'
                  ? 'เพิ่ม/แก้ไขเครื่องเลเซอร์ (Machine Profile)'
                  : showProfileModal === 'material'
                    ? 'เพิ่ม/แก้ไขค่าวัสดุ (Material Preset)'
                    : `ตั้งค่าจิ๊ก & Calibration (${activeJig?.name || ''})`}
              </h3>
              <button
                type="button"
                onClick={() => setShowProfileModal('none')}
                className="rounded-lg px-2 py-1 text-xs font-bold text-stone-500 hover:bg-stone-100"
              >
                ปิด
              </button>
            </div>

            {showProfileModal === 'machine' && (
              <div className="mt-3 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <label className="col-span-2 block">
                    <span className="font-bold">ชื่อเครื่อง</span>
                    <input
                      value={machForm.name}
                      onChange={(e) => setMachForm({ ...machForm, name: e.target.value })}
                      placeholder="เช่น Ortur Laser Master 3 10W"
                      className="mt-1 w-full rounded-lg border border-stone-300 px-2.5 py-1.5"
                    />
                  </label>
                  <label>
                    <span className="font-bold">กลุ่มโปรโตคอล</span>
                    <select
                      value={machForm.machineType}
                      onChange={(e) => setMachForm({ ...machForm, machineType: e.target.value as MachineType })}
                      className="mt-1 w-full rounded-lg border border-stone-300 px-2 py-1.5"
                    >
                      <option value="diode_grbl">Diode GRBL 1.1 (USB)</option>
                      <option value="grblhal_net">grblHAL / FluidNC (LAN/Wi-Fi)</option>
                      <option value="co2_lightburn">CO2 Ruida (LightBurn .lbrn2)</option>
                      <option value="xtool_export">xTool (SVG / .lbrn2)</option>
                      <option value="fiber_galvo">Fiber / MOPA Galvo</option>
                      <option value="virtual_sim">Virtual Simulator</option>
                    </select>
                  </label>
                  <label>
                    <span className="font-bold">เพดาน S-Max Ceiling</span>
                    <input
                      type="number"
                      value={machForm.sMaxCeiling}
                      onChange={(e) => setMachForm({ ...machForm, sMaxCeiling: Number(e.target.value) })}
                      className="mt-1 w-full rounded-lg border border-stone-300 px-2 py-1.5"
                    />
                  </label>
                  <label>
                    <span className="font-bold">กว้างเตียง X (mm)</span>
                    <input
                      type="number"
                      value={machForm.bedWidthMm}
                      onChange={(e) => setMachForm({ ...machForm, bedWidthMm: Number(e.target.value) })}
                      className="mt-1 w-full rounded-lg border border-stone-300 px-2 py-1.5"
                    />
                  </label>
                  <label>
                    <span className="font-bold">สูงเตียง Y (mm)</span>
                    <input
                      type="number"
                      value={machForm.bedHeightMm}
                      onChange={(e) => setMachForm({ ...machForm, bedHeightMm: Number(e.target.value) })}
                      className="mt-1 w-full rounded-lg border border-stone-300 px-2 py-1.5"
                    />
                  </label>
                  <label className="col-span-2">
                    <span className="font-bold">Watch Folder Path สำหรับ LightBurn (ถ้ามี)</span>
                    <input
                      value={machForm.watchFolderPath}
                      onChange={(e) => setMachForm({ ...machForm, watchFolderPath: e.target.value })}
                      placeholder="เช่น E:\LaserJobs\WatchFolder"
                      className="mt-1 w-full rounded-lg border border-stone-300 px-2.5 py-1.5"
                    />
                  </label>
                </div>
                <button
                  type="button"
                  onClick={handleSaveMachine}
                  className="w-full rounded-xl bg-amber-700 py-2 font-bold text-white hover:bg-amber-800"
                >
                  บันทึก Machine Profile
                </button>
              </div>
            )}

            {showProfileModal === 'material' && (
              <div className="mt-3 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <label className="col-span-2">
                    <span className="font-bold">ชื่อ Preset วัสดุ</span>
                    <input
                      value={matForm.name}
                      onChange={(e) => setMatForm({ ...matForm, name: e.target.value })}
                      placeholder="เช่น ไม้สักแกะสลัก (10W Diode)"
                      className="mt-1 w-full rounded-lg border border-stone-300 px-2.5 py-1.5"
                    />
                  </label>
                  <label>
                    <span className="font-bold">ความเร็ว (mm/min)</span>
                    <input
                      type="number"
                      value={matForm.speedMmMin}
                      onChange={(e) => setMatForm({ ...matForm, speedMmMin: Number(e.target.value) })}
                      className="mt-1 w-full rounded-lg border border-stone-300 px-2 py-1.5"
                    />
                  </label>
                  <label>
                    <span className="font-bold">กำลังไฟ (%)</span>
                    <input
                      type="number"
                      value={matForm.powerPct}
                      onChange={(e) => setMatForm({ ...matForm, powerPct: Number(e.target.value) })}
                      className="mt-1 w-full rounded-lg border border-stone-300 px-2 py-1.5"
                    />
                  </label>
                </div>
                <button
                  type="button"
                  onClick={handleSaveMaterial}
                  className="w-full rounded-xl bg-amber-700 py-2 font-bold text-white hover:bg-amber-800"
                >
                  บันทึก Material Preset
                </button>
              </div>
            )}

            {showProfileModal === 'jig' && activeJig && (
              <div className="mt-3 space-y-4 text-xs">
                <div className="rounded-xl border border-stone-200 p-3">
                  <p className="font-bold text-stone-800">เพิ่มช่องจิ๊กใหม่</p>
                  <div className="mt-2 grid grid-cols-5 gap-1.5">
                    <input
                      value={newSlotName}
                      onChange={(e) => setNewSlotName(e.target.value)}
                      placeholder="ชื่อช่อง"
                      className="col-span-2 rounded border border-stone-300 px-2 py-1"
                    />
                    <input
                      type="number"
                      value={newSlotX}
                      onChange={(e) => setNewSlotX(Number(e.target.value))}
                      placeholder="X"
                      className="rounded border border-stone-300 px-2 py-1"
                    />
                    <input
                      type="number"
                      value={newSlotY}
                      onChange={(e) => setNewSlotY(Number(e.target.value))}
                      placeholder="Y"
                      className="rounded border border-stone-300 px-2 py-1"
                    />
                    <select
                      value={newSlotShape}
                      onChange={(e) => setNewSlotShape(e.target.value as 'rect' | 'ellipse')}
                      className="rounded border border-stone-300 px-1 py-1"
                    >
                      <option value="rect">สี่เหลี่ยม</option>
                      <option value="ellipse">วงกลม/รี</option>
                    </select>
                  </div>
                  <div className="mt-1.5 flex gap-2">
                    <input
                      type="number"
                      value={newSlotW}
                      onChange={(e) => setNewSlotW(Number(e.target.value))}
                      placeholder="W (mm)"
                      className="w-24 rounded border border-stone-300 px-2 py-1"
                    />
                    <input
                      type="number"
                      value={newSlotH}
                      onChange={(e) => setNewSlotH(Number(e.target.value))}
                      placeholder="H (mm)"
                      className="w-24 rounded border border-stone-300 px-2 py-1"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomSlot}
                      className="flex items-center gap-1 rounded-lg bg-stone-900 px-3 py-1 font-bold text-white"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      เพิ่มช่อง
                    </button>
                  </div>
                </div>

                <div className="rounded-xl border border-stone-200 p-3">
                  <p className="font-bold text-stone-800">นำเข้าผังช่องจิ๊กจาก SVG (&lt;rect&gt;/&lt;circle&gt;/&lt;ellipse&gt;)</p>
                  <textarea
                    rows={3}
                    value={svgImportText}
                    onChange={(e) => setSvgImportText(e.target.value)}
                    placeholder='<svg><rect id="s1" x="10" y="10" width="50" height="30"/></svg>'
                    className="mt-1.5 w-full rounded-lg border border-stone-300 p-2 font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={handleImportSvgToJig}
                    className="mt-1.5 flex items-center gap-1 rounded-lg bg-sky-700 px-3 py-1.5 font-bold text-white hover:bg-sky-800"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    นำเข้า SVG ลงจิ๊กนี้
                  </button>
                </div>

                <div className="rounded-xl border border-stone-200 p-3">
                  <p className="font-bold text-stone-800">Calibration Matrix (2-4 จุดอ้างอิง)</p>
                  <div className="mt-2 space-y-1.5">
                    {calPoints.map((pt, i) => (
                      <div key={i} className="grid grid-cols-4 gap-1.5 text-[11px]">
                        <input
                          type="number"
                          value={pt.refX}
                          onChange={(e) =>
                            setCalPoints((prev) => prev.map((p, idx) => (idx === i ? { ...p, refX: Number(e.target.value) } : p)))
                          }
                          placeholder="Ref X"
                          className="rounded border border-stone-300 px-2 py-1"
                        />
                        <input
                          type="number"
                          value={pt.refY}
                          onChange={(e) =>
                            setCalPoints((prev) => prev.map((p, idx) => (idx === i ? { ...p, refY: Number(e.target.value) } : p)))
                          }
                          placeholder="Ref Y"
                          className="rounded border border-stone-300 px-2 py-1"
                        />
                        <input
                          type="number"
                          value={pt.measuredX}
                          onChange={(e) =>
                            setCalPoints((prev) =>
                              prev.map((p, idx) => (idx === i ? { ...p, measuredX: Number(e.target.value) } : p)),
                            )
                          }
                          placeholder="จริง X"
                          className="rounded border border-stone-300 px-2 py-1"
                        />
                        <input
                          type="number"
                          value={pt.measuredY}
                          onChange={(e) =>
                            setCalPoints((prev) =>
                              prev.map((p, idx) => (idx === i ? { ...p, measuredY: Number(e.target.value) } : p)),
                            )
                          }
                          placeholder="จริง Y"
                          className="rounded border border-stone-300 px-2 py-1"
                        />
                      </div>
                    ))}
                  </div>
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setCalPoints((prev) => [...prev, { refX: 0, refY: 150, measuredX: 0, measuredY: 150 }])
                      }
                      className="rounded border border-stone-300 px-2.5 py-1 font-semibold"
                    >
                      + เพิ่มจุด
                    </button>
                    <button
                      type="button"
                      onClick={handleApplyCalibration}
                      className="rounded-lg bg-emerald-700 px-3 py-1 font-bold text-white hover:bg-emerald-800"
                    >
                      คำนวณ & บันทึก Calibration
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

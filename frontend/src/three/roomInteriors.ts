import * as THREE from 'three';
import { CampusRoom } from '../data/campusData';

/**
 * Shared procedural interior furniture builder for all 7 floors.
 * Geometries & PBR materials are cached once and reused across rooms for lean draw calls.
 */
export class RoomInteriorBuilder {
  private geos: THREE.BufferGeometry[] = [];
  private mats: THREE.Material[] = [];

  private unitBox: THREE.BoxGeometry;
  private unitCyl: THREE.CylinderGeometry;

  private matWood: THREE.MeshStandardMaterial;
  private matDarkWood: THREE.MeshStandardMaterial;
  private matSteel: THREE.MeshStandardMaterial;
  private matBlackboard: THREE.MeshStandardMaterial;
  private matSeatBlue: THREE.MeshStandardMaterial;
  private matSeatOrange: THREE.MeshStandardMaterial;
  private matLabTop: THREE.MeshStandardMaterial;
  private matScreen: THREE.MeshStandardMaterial;
  private matCabinet: THREE.MeshStandardMaterial;
  private matBookA: THREE.MeshStandardMaterial;
  private matBookB: THREE.MeshStandardMaterial;
  private matWhiteFabric: THREE.MeshStandardMaterial;

  constructor() {
    this.unitBox = new THREE.BoxGeometry(1, 1, 1);
    this.unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
    this.geos.push(this.unitBox, this.unitCyl);

    this.matWood = new THREE.MeshStandardMaterial({ color: 0xb6895b, roughness: 0.65, metalness: 0.05 });
    this.matDarkWood = new THREE.MeshStandardMaterial({ color: 0x5c3d28, roughness: 0.6, metalness: 0.08 });
    this.matSteel = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.35, metalness: 0.78 });
    this.matBlackboard = new THREE.MeshStandardMaterial({ color: 0x163a2a, roughness: 0.82, metalness: 0.05 });
    this.matSeatBlue = new THREE.MeshStandardMaterial({ color: 0x254b7c, roughness: 0.75, metalness: 0.05 });
    this.matSeatOrange = new THREE.MeshStandardMaterial({ color: 0xc2410c, roughness: 0.7, metalness: 0.05 });
    this.matLabTop = new THREE.MeshStandardMaterial({ color: 0x1e242b, roughness: 0.3, metalness: 0.2 });
    this.matScreen = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: 0x1e3a5f,
      emissiveIntensity: 0.45,
      roughness: 0.2,
      metalness: 0.6,
    });
    this.matCabinet = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.45, metalness: 0.55 });
    this.matBookA = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.8 });
    this.matBookB = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.8 });
    this.matWhiteFabric = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.85 });

    this.mats.push(
      this.matWood,
      this.matDarkWood,
      this.matSteel,
      this.matBlackboard,
      this.matSeatBlue,
      this.matSeatOrange,
      this.matLabTop,
      this.matScreen,
      this.matCabinet,
      this.matBookA,
      this.matBookB,
      this.matWhiteFabric
    );
  }

  private addBox(
    parent: THREE.Group,
    w: number,
    h: number,
    d: number,
    x: number,
    yBottom: number,
    z: number,
    mat: THREE.Material
  ) {
    const m = new THREE.Mesh(this.unitBox, mat);
    m.scale.set(w, h, d);
    m.position.set(x, yBottom + h / 2, z);
    parent.add(m);
    return m;
  }

  public buildRoomInterior(room: CampusRoom, floorY: number): THREE.Group {
    const group = new THREE.Group();
    group.position.set(room.pos3D.x, floorY, room.pos3D.z);

    const w = Math.max(1.8, room.pos3D.w - 0.35);
    const d = Math.max(1.8, room.pos3D.d - 0.35);

    const isComputerCentre =
      room.code === '019' || room.code === 'CC-6' || room.code === 'LANG';
    const isLibrary = room.code === '113' || room.code === 'DLIB';
    const isSeminar = room.code === '216';
    const isCanteen = room.code === 'CAFE';
    const isMedical = room.code === 'MED';

    if (isSeminar) {
      this.populateSeminarHall(group, w, d);
    } else if (isLibrary) {
      this.populateLibrary(group, w, d);
    } else if (isComputerCentre) {
      this.populateComputerCentre(group, w, d);
    } else if (isCanteen) {
      this.populateCanteen(group, w, d);
    } else if (isMedical) {
      this.populateMedicalRoom(group, w, d);
    } else if (room.category === 'Academic') {
      this.populateClassroom(group, w, d);
    } else if (room.category === 'Laboratories') {
      this.populateLaboratory(group, w, d);
    } else if (
      room.category === 'Workshops' ||
      room.category === 'Fine Arts' ||
      room.category === 'Applied Arts'
    ) {
      this.populateWorkshopOrStudio(group, w, d, room.code === '411 & 412');
    } else {
      this.populateAdminOffice(group, w, d, room.code === 'MAIN');
    }

    return group;
  }

  private populateClassroom(group: THREE.Group, w: number, d: number) {
    // Blackboard on North/West front wall
    const boardW = Math.min(2.2, w * 0.65);
    this.addBox(group, boardW, 0.85, 0.06, 0, 0.85, -d / 2 + 0.14, this.matBlackboard);
    // Teacher podium & desk
    this.addBox(group, 1.0, 0.55, 0.48, -w * 0.22, 0, -d / 2 + 0.68, this.matDarkWood);

    // Student desks & benches in neat rows
    const cols = w > 4.2 ? 3 : 2;
    const rows = d > 3.5 ? 3 : 2;
    const startX = -w * 0.3;
    const spanX = w * 0.6;
    const startZ = -d * 0.05;
    const spanZ = d * 0.42;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const dx = startX + (c * spanX) / (cols - 1);
        const dz = startZ + (r * spanZ) / (rows - 1);
        // Desk top + legs
        this.addBox(group, 0.82, 0.06, 0.34, dx, 0.52, dz, this.matWood);
        this.addBox(group, 0.72, 0.52, 0.06, dx, 0, dz, this.matSteel);
        // Student bench behind desk
        this.addBox(group, 0.8, 0.05, 0.24, dx, 0.34, dz + 0.28, this.matWood);
        this.addBox(group, 0.72, 0.34, 0.05, dx, 0, dz + 0.28, this.matSteel);
      }
    }
  }

  private populateLaboratory(group: THREE.Group, w: number, d: number) {
    // Wall storage cabinets
    this.addBox(group, Math.min(1.8, w * 0.5), 1.4, 0.36, 0, 0, -d / 2 + 0.25, this.matCabinet);

    // Parallel lab island workbenches with equipment units
    const benchCount = d > 4.5 ? 3 : 2;
    const benchW = Math.min(2.8, w * 0.72);
    for (let i = 0; i < benchCount; i++) {
      const bz = -d * 0.12 + (i * d * 0.56) / (benchCount - 1) - 0.15;
      // Black chemical-resistant workbench top + steel underframe
      this.addBox(group, benchW, 0.08, 0.64, 0, 0.62, bz, this.matLabTop);
      this.addBox(group, benchW - 0.15, 0.62, 0.52, 0, 0, bz, this.matSteel);
      // Benchtop instruments / monitors
      this.addBox(group, 0.35, 0.24, 0.24, -benchW * 0.25, 0.7, bz, this.matCabinet);
      this.addBox(group, 0.32, 0.22, 0.22, benchW * 0.25, 0.7, bz, this.matScreen);
    }
  }

  private populateComputerCentre(group: THREE.Group, w: number, d: number) {
    // Networking server rack in corner
    this.addBox(group, 0.55, 1.55, 0.55, -w / 2 + 0.45, 0, -d / 2 + 0.45, this.matScreen);

    // Rows of computer desks with monitors & chairs
    const rows = d > 4.5 ? 3 : 2;
    const cols = w > 4 ? 3 : 2;
    const deskW = Math.min(2.6, w * 0.74);

    for (let r = 0; r < rows; r++) {
      const rz = -d * 0.22 + (r * d * 0.58) / Math.max(1, rows - 1);
      this.addBox(group, deskW, 0.06, 0.52, 0.15, 0.58, rz, this.matWood);
      this.addBox(group, deskW - 0.2, 0.58, 0.08, 0.15, 0, rz, this.matSteel);

      for (let c = 0; c < cols; c++) {
        const mx = 0.15 - deskW * 0.34 + (c * deskW * 0.68) / Math.max(1, cols - 1);
        // Desktop monitor
        this.addBox(group, 0.38, 0.28, 0.05, mx, 0.68, rz - 0.08, this.matScreen);
        this.addBox(group, 0.12, 0.08, 0.12, mx, 0.64, rz - 0.08, this.matSteel);
        // Office chair
        this.addBox(group, 0.32, 0.36, 0.32, mx, 0, rz + 0.42, this.matSeatBlue);
      }
    }
  }

  private populateLibrary(group: THREE.Group, w: number, d: number) {
    // Parallel tall bookshelves on West/North zone
    const shelfRows = d > 6 ? 4 : 2;
    for (let i = 0; i < shelfRows; i++) {
      const sz = -d * 0.34 + i * 1.15;
      const sw = Math.min(2.4, w * 0.65);
      this.addBox(group, sw, 1.55, 0.38, 0, 0, sz, this.matDarkWood);
      // Colored book spine stripes
      this.addBox(group, sw - 0.12, 0.24, 0.4, 0, 0.45, sz, this.matBookA);
      this.addBox(group, sw - 0.12, 0.24, 0.4, 0, 0.95, sz, this.matBookB);
    }

    // Study reading tables & chairs in South bay
    this.addBox(group, Math.min(2.0, w * 0.58), 0.58, 0.85, 0, 0, d * 0.26, this.matWood);
    this.addBox(group, 0.34, 0.4, 0.34, -0.5, 0, d * 0.26 + 0.62, this.matSeatBlue);
    this.addBox(group, 0.34, 0.4, 0.34, 0.5, 0, d * 0.26 + 0.62, this.matSeatBlue);
  }

  private populateSeminarHall(group: THREE.Group, w: number, d: number) {
    // Raised stage platform + podium + presentation screen
    this.addBox(group, w * 0.72, 0.28, 1.35, 0, 0, -d / 2 + 0.85, this.matDarkWood);
    this.addBox(group, 0.5, 0.9, 0.4, -w * 0.2, 0.28, -d / 2 + 1.0, this.matWood);
    this.addBox(group, w * 0.55, 1.2, 0.08, 0, 0.75, -d / 2 + 0.18, this.matWhiteFabric);

    // Auditorium seating rows
    const rows = 3;
    const cols = 5;
    for (let r = 0; r < rows; r++) {
      const rz = -0.1 + r * 1.05;
      for (let c = 0; c < cols; c++) {
        const cx = -w * 0.34 + (c * w * 0.68) / (cols - 1);
        this.addBox(group, 0.46, 0.46, 0.42, cx, 0, rz, this.matSeatOrange);
      }
    }
  }

  private populateWorkshopOrStudio(group: THREE.Group, w: number, d: number, isDisplayGallery: boolean) {
    if (isDisplayGallery) {
      // Exhibition display plinths & studio easels for Rooms 411 & 412
      const plinthPositions = [
        [-w * 0.26, -d * 0.22],
        [w * 0.26, -d * 0.22],
        [0, 0],
        [-w * 0.26, d * 0.24],
        [w * 0.26, d * 0.24],
      ];
      for (const [px, pz] of plinthPositions) {
        this.addBox(group, 0.85, 0.88, 0.85, px, 0, pz, this.matWhiteFabric);
        this.addBox(group, 0.45, 0.45, 0.45, px, 0.88, pz, this.matSeatOrange);
      }
      return;
    }

    // Heavy studio drafting tables / fabrication benches
    const cols = w > 4.2 ? 3 : 2;
    const rows = d > 4.2 ? 3 : 2;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const tx = -w * 0.28 + (c * w * 0.56) / (cols - 1);
        const tz = -d * 0.26 + (r * d * 0.52) / (rows - 1);
        this.addBox(group, 1.15, 0.08, 0.72, tx, 0.65, tz, this.matWood);
        this.addBox(group, 1.0, 0.65, 0.58, tx, 0, tz, this.matSteel);
      }
    }
  }

  private populateAdminOffice(group: THREE.Group, w: number, d: number, isReceptionLobby: boolean) {
    if (isReceptionLobby) {
      // Reception curved/long counter + visitor seating
      this.addBox(group, Math.min(3.2, w * 0.65), 0.95, 0.62, 0, 0, -d * 0.15, this.matDarkWood);
      this.addBox(group, 1.6, 0.42, 0.5, -w * 0.25, 0, d * 0.25, this.matSeatOrange);
      this.addBox(group, 1.6, 0.42, 0.5, w * 0.25, 0, d * 0.25, this.matSeatOrange);
      return;
    }

    // Executive / office desk + visitor chairs + filing cabinets
    this.addBox(group, Math.min(1.75, w * 0.52), 0.64, 0.78, 0, 0, -0.1, this.matDarkWood);
    this.addBox(group, 0.44, 0.55, 0.44, 0, 0, -0.72, this.matSeatOrange);
    this.addBox(group, 0.4, 0.44, 0.4, -0.45, 0, 0.55, this.matSeatBlue);
    this.addBox(group, 0.4, 0.44, 0.4, 0.45, 0, 0.55, this.matSeatBlue);
    this.addBox(group, 1.1, 1.35, 0.38, -w * 0.26, 0, -d / 2 + 0.28, this.matCabinet);
  }

  private populateCanteen(group: THREE.Group, w: number, d: number) {
    // Food service counter along North wall
    this.addBox(group, w * 0.75, 0.88, 0.55, 0, 0, -d / 2 + 0.45, this.matCabinet);
    // Dining tables with benches
    const cols = Math.max(2, Math.floor(w / 2.4));
    for (let c = 0; c < cols; c++) {
      const tx = -w * 0.34 + (c * w * 0.68) / Math.max(1, cols - 1);
      this.addBox(group, 1.25, 0.62, 0.68, tx, 0, 0.35, this.matWood);
      this.addBox(group, 1.15, 0.38, 0.26, tx, 0, 0.86, this.matSeatOrange);
    }
  }

  private populateMedicalRoom(group: THREE.Group, w: number, d: number) {
    // Examination bed + medical supply cabinet + desk
    this.addBox(group, 1.65, 0.54, 0.78, -w * 0.18, 0, 0, this.matWhiteFabric);
    this.addBox(group, 0.8, 1.35, 0.38, w * 0.26, 0, -d / 2 + 0.3, this.matCabinet);
    this.addBox(group, 0.9, 0.6, 0.52, w * 0.22, 0, d * 0.22, this.matWood);
  }

  public dispose() {
    this.geos.forEach((g) => g.dispose());
    this.mats.forEach((m) => m.dispose());
  }
}

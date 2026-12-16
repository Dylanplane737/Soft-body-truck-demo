import * as THREE from 'three';

const TRAFFIC_COLORS = [
  0xc6cbd0, 0x315f86, 0x8d3834, 0x777e76, 0x1b2229,
  0xc8a74b, 0xeeeeea, 0x556d54, 0x8b8d91, 0x9a5c3c
];
const ALLOWED_ROADS = new Set([
  'motorway','trunk','primary','secondary','tertiary','unclassified',
  'residential','living_street','service','road'
]);

function makeRoute(points) {
  const clean = (points || []).filter(p => Number.isFinite(p?.x) && Number.isFinite(p?.z));
  if (clean.length < 2) return null;
  const cumulative = [0];
  let total = 0;
  for (let i=1;i<clean.length;i++) {
    total += Math.hypot(clean[i].x-clean[i-1].x, clean[i].z-clean[i-1].z);
    cumulative.push(total);
  }
  return total > 20 ? { points: clean, cumulative, total } : null;
}

function sampleRoute(route, distance, direction) {
  const d = direction > 0 ? distance : route.total-distance;
  for (let i=1;i<route.points.length;i++) {
    if (d <= route.cumulative[i]) {
      const a=route.points[i-1], b=route.points[i];
      const length=route.cumulative[i]-route.cumulative[i-1];
      const t=THREE.MathUtils.clamp((d-route.cumulative[i-1])/Math.max(.001,length),0,1);
      const dx=b.x-a.x, dz=b.z-a.z;
      const sign=direction>0?1:-1;
      return {x:a.x+dx*t,z:a.z+dz*t,dx:dx/Math.max(.001,length)*sign,dz:dz/Math.max(.001,length)*sign};
    }
  }
  const a=route.points[route.points.length-2],b=route.points[route.points.length-1];
  const sign=direction>0?1:-1, length=Math.hypot(b.x-a.x,b.z-a.z)||1;
  return {x:b.x,z:b.z,dx:(b.x-a.x)/length*sign,dz:(b.z-a.z)/length*sign};
}

function insidePolygon(x,z,polygon) {
  let inside=false;
  for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
    const a=polygon[i],b=polygon[j];
    if(((a.z>z)!==(b.z>z))&&x<(b.x-a.x)*(z-a.z)/((b.z-a.z)||1e-9)+a.x)inside=!inside;
  }
  return inside;
}

function yawFromDirection(dx,dz) {
  return Math.atan2(-dz,dx);
}

export class TrafficSystem {
  constructor(scene, physics, rapier) {
    this.scene=scene;
    this.physics=physics;
    this.R=rapier;
    this.entities=[];
    this.pathIds=new Set();
    this.lotIds=new Set();
    this.nextId=1;
    this.maxTraffic=22;
    this.maxParked=22;

    this.bodyGeometry=new THREE.BoxGeometry(4.05,.68,1.82);
    this.hoodGeometry=new THREE.BoxGeometry(1.15,.16,1.72);
    this.cabinGeometry=new THREE.BoxGeometry(1.92,.72,1.48);
    this.roofGeometry=new THREE.BoxGeometry(1.38,.10,1.44);
    this.wheelGeometry=new THREE.CylinderGeometry(.36,.36,.24,12);
    this.glassMaterial=new THREE.MeshStandardMaterial({color:0x24394a,metalness:.18,roughness:.26});
    this.darkMaterial=new THREE.MeshStandardMaterial({color:0x151a1f,roughness:.82});
    this.chromeMaterial=new THREE.MeshStandardMaterial({color:0x9ca5aa,metalness:.7,roughness:.32});
    this.headlightMaterial=new THREE.MeshBasicMaterial({color:0xfff0ce});
    this.tailMaterial=new THREE.MeshBasicMaterial({color:0xd33b32});
  }

  makeVisual(color) {
    const root=new THREE.Group();
    const paint=new THREE.MeshStandardMaterial({color,metalness:.34,roughness:.42});
    const body=new THREE.Mesh(this.bodyGeometry,paint);
    body.position.y=.68;
    body.castShadow=true;
    root.add(body);
    const hood=new THREE.Mesh(this.hoodGeometry,paint);
    hood.position.set(1.36,1.03,0);
    root.add(hood);
    const cabin=new THREE.Mesh(this.cabinGeometry,this.glassMaterial);
    cabin.position.set(-.05,1.20,0);
    root.add(cabin);
    const roof=new THREE.Mesh(this.roofGeometry,paint);
    roof.position.set(-.06,1.61,0);
    root.add(roof);
    for(const side of [-1,1]){
      const head=new THREE.Mesh(new THREE.BoxGeometry(.08,.14,.32),this.headlightMaterial);
      head.position.set(2.04,.83,side*.56);root.add(head);
      const tail=new THREE.Mesh(new THREE.BoxGeometry(.08,.14,.30),this.tailMaterial);
      tail.position.set(-2.04,.83,side*.58);root.add(tail);
    }
    for(const x of [-1.31,1.31]){
      for(const z of [-.91,.91]){
        const wheel=new THREE.Mesh(this.wheelGeometry,this.darkMaterial);
        wheel.rotation.x=Math.PI/2;
        wheel.position.set(x,.36,z);
        root.add(wheel);
        const hub=new THREE.Mesh(new THREE.CylinderGeometry(.16,.16,.25,10),this.chromeMaterial);
        hub.rotation.x=Math.PI/2;hub.position.set(x,.36,z);root.add(hub);
      }
    }
    this.scene.add(root);
    return root;
  }

  addVehicle(spawn, options={}) {
    const yaw=Number.isFinite(spawn.yaw)?spawn.yaw:0;
    const moving=options.moving===true;
    const color=options.color ?? TRAFFIC_COLORS[this.nextId%TRAFFIC_COLORS.length];
    const root=this.makeVisual(color);
    root.position.set(spawn.x,0,spawn.z);
    root.rotation.y=yaw;
    const rotation={x:0,y:Math.sin(yaw/2),z:0,w:Math.cos(yaw/2)};
    const descriptor=moving
      ? this.R.RigidBodyDesc.kinematicPositionBased().setTranslation(spawn.x,.68,spawn.z).setRotation(rotation).setCanSleep(false)
      : this.R.RigidBodyDesc.fixed().setTranslation(spawn.x,.68,spawn.z).setRotation(rotation);
    const body=this.physics.createRigidBody(descriptor);
    this.physics.createCollider(
      this.R.ColliderDesc.cuboid(1.92,.48,.84).setFriction(.68).setRestitution(.04),
      body
    );
    const entity={
      id:this.nextId++,root,body,spawn:{x:spawn.x,z:spawn.z,yaw},
      kind:moving?'traffic':'parked',moving,path:null,distance:0,direction:1,speed:0,
      color,isPlayerCar:false
    };
    this.entities.push(entity);
    return entity;
  }

  addParkedVehicle(spawn,color=TRAFFIC_COLORS[this.nextId%TRAFFIC_COLORS.length]) {
    return this.addVehicle(spawn,{moving:false,color});
  }

  addTrafficVehicle(path,route,index) {
    const seed=Math.abs(Number.parseInt(String(path.id),10)||index*47);
    const distance=12+(seed%Math.max(18,Math.floor(route.total*.62)));
    const sample=sampleRoute(route,Math.min(distance,route.total-8),1);
    if(!sample)return null;
    const entity=this.addVehicle(
      {x:sample.x,z:sample.z,yaw:yawFromDirection(sample.dx,sample.dz)},
      {moving:true,color:TRAFFIC_COLORS[seed%TRAFFIC_COLORS.length]}
    );
    entity.path=route;
    entity.pathId=String(path.id);
    entity.distance=Math.min(distance,route.total-8);
    entity.direction=1;
    entity.speed=7.5+(seed%7)*.85;
    return entity;
  }

  syncWorld(world) {
    if(!world)return;
    const paths=typeof world.getTrafficRoadPaths==='function'?world.getTrafficRoadPaths():[];
    let pathIndex=0;
    for(const path of paths){
      if(this.entities.filter(e=>e.moving).length>=this.maxTraffic)break;
      const id=String(path.id??'');
      if(!id||this.pathIds.has(id)||!ALLOWED_ROADS.has(path.highway))continue;
      const route=makeRoute(path.points);
      if(!route||route.total<95)continue;
      this.pathIds.add(id);
      this.addTrafficVehicle(path,route,pathIndex++);
    }

    const lots=typeof world.getAllParkingPolygons==='function'?world.getAllParkingPolygons():[];
    let parked=this.entities.filter(e=>!e.moving).length;
    for(const polygon of lots){
      if(parked>=this.maxParked)break;
      if(!Array.isArray(polygon)||polygon.length<4)continue;
      const xs=polygon.map(p=>p.x),zs=polygon.map(p=>p.z);
      const minX=Math.min(...xs),maxX=Math.max(...xs),minZ=Math.min(...zs),maxZ=Math.max(...zs);
      const key=[minX,maxX,minZ,maxZ].map(n=>Math.round(n/3)).join(':');
      if(this.lotIds.has(key))continue;
      this.lotIds.add(key);
      const alongX=(maxX-minX)>=(maxZ-minZ);
      let made=0;
      const rowStart=alongX?minZ+3.7:minX+3.7;
      const rowEnd=alongX?maxZ-2.6:maxX-2.6;
      for(let row=rowStart;row<rowEnd&&made<3&&parked<this.maxParked;row+=5.7){
        for(let slot=(alongX?minX:minZ)+4.5;slot<(alongX?maxX:maxZ)-3&&made<3&&parked<this.maxParked;slot+=6.1){
          const x=alongX?slot:row,z=alongX?row:slot;
          if(!insidePolygon(x,z,polygon))continue;
          this.addParkedVehicle({x,z,yaw:alongX?0:Math.PI/2});
          made++;parked++;
        }
      }
    }
  }

  update(dt,focus=null) {
    for(let i=this.entities.length-1;i>=0;i--){
      const entity=this.entities[i];
      if(!entity.moving)continue;
      if(focus&&Math.hypot(entity.spawn.x-focus.x,entity.spawn.z-focus.z)>1600){
        this.removeVehicle(entity);
        continue;
      }
      entity.distance+=entity.speed*dt;
      if(entity.direction>0&&entity.distance>entity.path.total-7){
        entity.distance=entity.path.total-7;entity.direction=-1;
      }else if(entity.direction<0&&entity.distance<7){
        entity.distance=7;entity.direction=1;
      }
      const p=sampleRoute(entity.path,entity.distance,entity.direction);
      const yaw=yawFromDirection(p.dx,p.dz);
      entity.spawn={x:p.x,z:p.z,yaw};
      entity.root.position.set(p.x,0,p.z);
      entity.root.rotation.y=yaw;
      entity.body.setNextKinematicTranslation({x:p.x,y:.68,z:p.z});
      entity.body.setNextKinematicRotation({x:0,y:Math.sin(yaw/2),z:0,w:Math.cos(yaw/2)});
    }
  }

  nearestVehicle(position,maxDistance=8) {
    let best=null;
    for(const entity of this.entities){
      const d=Math.hypot(entity.spawn.x-position.x,entity.spawn.z-position.z);
      if(d<=maxDistance&&(!best||d<best.distance))best={entity,distance:d};
    }
    return best;
  }

  removeVehicle(entity) {
    if(!entity)return;
    const index=this.entities.indexOf(entity);
    if(index<0)return;
    if(entity.pathId)this.pathIds.delete(entity.pathId);
    try{this.physics.removeRigidBody(entity.body);}catch(error){console.warn('Could not remove traffic collision body:',error);}
    this.scene.remove(entity.root);
    this.entities.splice(index,1);
  }

  clear() {
    for(const entity of [...this.entities])this.removeVehicle(entity);
    this.pathIds.clear();
    this.lotIds.clear();
  }

  get trafficCount(){return this.entities.filter(e=>e.moving).length;}
  get parkedCount(){return this.entities.filter(e=>!e.moving).length;}
}

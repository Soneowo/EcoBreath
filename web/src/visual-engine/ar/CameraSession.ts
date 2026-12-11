export type CameraMode='simulation'|'pending'|'camera';
export interface CameraState { mode:CameraMode;reason:string }
export interface CameraTrack { stop():void;addEventListener?(type:'ended',listener:()=>void):void;removeEventListener?(type:'ended',listener:()=>void):void }
export interface CameraStream { getTracks():CameraTrack[] }
export interface CameraAccess { secure:boolean;available:boolean;request():Promise<CameraStream> }
export interface CameraSessionCallbacks { state(next:CameraState):void;stream(stream:CameraStream|null):void }
export interface CameraHostState {data:object;active:boolean;enabled:boolean}

export function cameraFailureReason(error:unknown) {
  const name=typeof error==='object'&&error!==null&&'name' in error?String(error.name):'';
  if(name==='NotAllowedError'||name==='PermissionDeniedError')return '相机授权未开启，已继续使用 AR SIMULATION。可在浏览器设置后重新点击 CAMERA。';
  if(name==='NotFoundError'||name==='DevicesNotFoundError')return '没有可用相机，已进入 AR SIMULATION。';
  if(name==='NotReadableError'||name==='TrackStartError')return '相机暂不可用或被占用，已进入 AR SIMULATION。';
  return '相机未能启动，已继续使用 AR SIMULATION。';
}

/** Requests occur only in explicit open(). Generation ownership stops late streams after hide/unmount. */
export class CameraSession {
  private generation=0;private current:CameraStream|null=null;private disposed=false;
  private endedListeners:Array<{track:CameraTrack;listener:()=>void}>=[];
  private hostData:object|null=null;
  private snapshot:CameraState={mode:'simulation',reason:'AR SIMULATION · 尚未请求相机。'};
  constructor(private readonly callbacks:CameraSessionCallbacks){}
  getState(){return this.snapshot;}
  syncHost(host:CameraHostState){
    if(this.disposed)return;const changed=this.hostData!==null&&this.hostData!==host.data;this.hostData=host.data;
    if(changed)this.suspend('数据版本已改变，相机已停止；请按需重新开启 CAMERA。');
    else if(!host.active&&(this.snapshot.mode==='camera'||this.snapshot.mode==='pending'))this.suspend('已离开相机视图；相机已停止。');
    else if(this.snapshot.mode==='camera'&&!host.enabled)this.suspend('相机状态已重置，已继续使用 AR SIMULATION。');
  }
  async open(access:CameraAccess) {
    if(this.disposed)return;
    this.stopTracks();const generation=++this.generation;
    if(!access.secure){this.publish({mode:'simulation',reason:'当前环境不支持安全相机访问，已进入 AR SIMULATION。请使用本机或 HTTPS 页面。'});return;}
    if(!access.available){this.publish({mode:'simulation',reason:'浏览器没有相机接口，已进入 AR SIMULATION。'});return;}
    this.publish({mode:'pending',reason:'等待你的相机授权；此时仍可查看样例背景。'});
    try{
      const stream=await access.request();
      if(this.disposed||generation!==this.generation){stream.getTracks().forEach(track=>track.stop());return;}
      if(!stream.getTracks().length)throw new Error('No active camera track');
      this.current=stream;
      this.endedListeners=stream.getTracks().map(track=>{const listener=()=>this.suspend('相机画面已结束，已回到 AR SIMULATION。');track.addEventListener?.('ended',listener);return{track,listener};});
      this.callbacks.stream(stream);this.publish({mode:'camera',reason:'CAMERA OVERLAY · 仅屏幕叠加，不进行定位或空间重建。'});
    }catch(error){if(this.disposed||generation!==this.generation)return;this.stopTracks();this.publish({mode:'simulation',reason:cameraFailureReason(error)});}
  }
  suspend(reason='相机已关闭，继续使用 AR SIMULATION。'){
    if(this.disposed)return;++this.generation;this.stopTracks();this.publish({mode:'simulation',reason});
  }
  dispose(){if(this.disposed)return;++this.generation;this.stopTracks();this.disposed=true;}
  private stopTracks(){
    for(const {track,listener} of this.endedListeners)track.removeEventListener?.('ended',listener);
    this.endedListeners=[];const stream=this.current;this.current=null;
    this.callbacks.stream(null);stream?.getTracks().forEach(track=>track.stop());
  }
  private publish(next:CameraState){if(this.disposed)return;this.snapshot=next;this.callbacks.state(next);}
}

export default CameraSession;

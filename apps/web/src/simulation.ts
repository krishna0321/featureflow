import {evaluateFlag} from '@featureflow/engine';
export const examples = [{key:'new-dashboard',name:'New dashboard'},{key:'experiment-button',name:'Experimental button'},{key:'announcement-banner',name:'Announcement banner'},{key:'compact-layout',name:'Compact layout'}];
export function evaluateDemo(key:string,userId:string,role:string,rollout:number,enabled:boolean){
  return evaluateFlag({key,type:'boolean',enabled,defaultValue:false,value:true,rolloutPercentage:rollout,version:1,rules:[{attribute:'role',operator:'equals',operand:'beta',value:true}]},{userId,role},false,key);
}

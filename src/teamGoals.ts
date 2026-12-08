export type GoalProgress = { cents:number; programmed:number; excluded:number };

export function goalStatus(target:number|undefined,progress:GoalProgress):{tone:'none'|'met'|'partial'|'below';label:string}{
  if(target===undefined)return {tone:'none',label:'Sem meta'};
  if(!progress.programmed)return {tone:'none',label:'Sem programação'};
  if(progress.cents>=target)return {tone:'met',label:'Atingida'};
  if(progress.excluded)return {tone:'partial',label:'Parcial'};
  return {tone:'below',label:'Abaixo'};
}

const percent=new Intl.NumberFormat('pt-BR',{style:'percent',maximumFractionDigits:2});

export function goalPercent(cents:number,target:number){
  if(cents>=target)return percent.format(cents/target);
  return percent.format(Math.floor(cents*10000/target)/10000);
}

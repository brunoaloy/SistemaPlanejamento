import {createContext,useContext,useEffect,useState} from 'react';
import type {Dispatch,SetStateAction} from 'react';

export const AccountPreferenceContext=createContext<number|null>(null);

export function useAccountPreference<T>(key:string,fallback:T,validate:(value:unknown)=>value is T,accountId?:number|null):[T,Dispatch<SetStateAction<T>>]{
 const contextAccount=useContext(AccountPreferenceContext);
 const owner=accountId===undefined?contextAccount:accountId;
 const scopedKey=owner?`${key}.user.${owner}`:key;
 function read():T{
  try{
   const saved=localStorage.getItem(scopedKey)??(owner?localStorage.getItem(key):null);
   if(saved===null)return fallback;
   let value:unknown;
   try{value=JSON.parse(saved)}catch{value=saved}
   return validate(value)?value:fallback;
  }catch{return fallback}
 }
 const [stored,setStored]=useState(()=>({key:scopedKey,value:read()}));
 const value=stored.key===scopedKey?stored.value:read();
 useEffect(()=>{
  if(stored.key!==scopedKey){setStored({key:scopedKey,value});return;}
  try{localStorage.setItem(scopedKey,JSON.stringify(stored.value))}catch{/* Preferência disponível nesta sessão. */}
 },[scopedKey,stored]);
 const update:Dispatch<SetStateAction<T>>=next=>setStored(previous=>{
  const current=previous.key===scopedKey?previous.value:value;
  return {key:scopedKey,value:typeof next==='function'?(next as (old:T)=>T)(current):next};
 });
 return [value,update];
}

export const isStringArray=(value:unknown):value is string[]=>Array.isArray(value)&&value.every(item=>typeof item==='string');

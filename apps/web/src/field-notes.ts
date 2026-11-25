import type { FieldNote } from './journey';

// ARC's native palette. These colours are also the dye on the camp's keepsakes.
export const echoColors=['#ffffff','#cccccc','#999999','#666666','#333333','#000000','#e53aa3','#ff7bcc','#f93c31','#1e93ff','#88d8f1','#ffdc00','#ff851b','#921231','#4fcc30','#a356d6'];

export function paintFilm(canvas:HTMLCanvasElement,grid:number[][]){
 canvas.width=64;canvas.height=64;
 const ctx=canvas.getContext('2d')!;
 for(let y=0;y<64;y++)for(let x=0;x<64;x++){
  ctx.fillStyle=echoColors[grid[y]?.[x]??5];ctx.fillRect(x,y,1,1);
 }
}

export function fieldAction(note:FieldNote){
 const name=({ACTION1:'向上',ACTION2:'向下',ACTION3:'向左',ACTION4:'向右',ACTION5:'空格动作',ACTION7:'Z 动作'} as Record<string,string>)[note.action.name];
 return name??(note.action.name==='ACTION6'?`点击 (${note.action.x}, ${note.action.y})`:note.action.name);
}

export function fieldObservation(note:FieldNote){
 return note.levels_gained>0?`新的关卡回应了 · ${note.changed_pixels} 格变化`:note.changed_pixels===0?'这一步，画面没有改变':`${note.changed_pixels} 格画面发生变化`;
}

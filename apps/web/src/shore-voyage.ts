import './shore-voyage.css';
import type { EchoVoyage } from './echo-hunt';
import { echoColors } from './field-notes';

export function paperBoat(){
 return '<svg viewBox="0 0 80 54" aria-hidden="true"><path fill="#a3c7bf" opacity=".6" d="M7 44h60v2H7zM17 50h41v2H17z"/><path fill="#e9c783" d="M8 27h65L57 42H25z"/><path fill="#fff2ce" d="m11 26 23-16 8 17zm31 1 8-22 20 22z"/><path fill="#c19b5b" d="m35 11 7 16H11zm7 16H71L57 42z"/><path fill="#ffe4a4" d="M37 19h9v14h-9z"/><path fill="#fff9de" d="M40 21h3v8h-3z"/></svg>';
}

export function shoreStory(v:EchoVoyage|undefined){
 const status=v?.status??'idle';
 if(status==='complete')return v?.ending==='harbor'?{chapter:'终章 · 为归来的人留一盏灯',title:'岸上有了归航灯',text:'你把灯留在了岸边。纸船轻轻靠过来，船里只有一句话：「原来这里有人等。」今晚，湖上有了一个可以回来的地方。',cta:'去岸边看看'}:{chapter:'终章 · 给远方的人寄一封信',title:'你的回信出发了',text:'你把灯放进纸船，推向湖心。很远的地方亮了一下，又亮了一下——有人认出了你的灯号。岸边留下了一只小小的信箱。',cta:'去岸边看看'};
 if(status==='ready')return {chapter:'第二幕 · 灯号已经接通',title:'这束光，要送给谁？',text:'纸船认出了你发出的两拍灯号，正向岸边靠近。把灯带回去：留在岸上，等远方的人归来；或放进纸船，告诉远方这里有人。',cta:'带灯回岸边'};
 if(status==='sailing')return {chapter:'第一幕 · 湖上正在等你的回应',title:v?.step?'第一拍收到了，再来一拍':'灯号已选好，轮到你了',text:v?.route==='return'?'让同一小块先发生变化，再回到出发时的样子。第二步之前，想想什么动作能让它回来。':'让同一小块先保持原样，再发生变化。选择不同的动作，试着给它打出一静一动的节拍。',cta:'继续发灯号'};
 if(status==='failed')return {chapter:'第一幕 · 风吹乱了灯号',title:'纸船还在等，再试一次',text:'这次的两拍没有对上。看看刚才哪一步与你想的不同，换一种操作，再向它打个招呼。已经捉到的光都还在。',cta:'再试一次灯号'};
 return {chapter:'湖畔短篇 · 雾湖来信',title:'雾里，有一只纸船',text:'艾琳捡到一张湿漉漉的纸条：「如果岸上还有人，请亮两次灯。」去回声门观察装置，选一段两拍灯号，让纸船知道你在这里。',cta:'去回声门试灯号'};
}

export function shoreMarkup(v:EchoVoyage|undefined,near:boolean,busy:boolean,nextLabel='继续探索回声门'){
 const story=shoreStory(v),ready=v?.status==='ready',complete=v?.status==='complete';
 return `<div class="shore-story-heading"><div><span>${story.chapter}</span><h2>${story.title}</h2></div><div class="shore-paperboat" style="--signal:${echoColors[v?.color??11]??'#ffdc00'}">${paperBoat()}</div></div><p>${story.text}</p>${ready&&near?`<div class="shore-ending-options" aria-label="为雾湖来信选择结尾"><button data-voyage-ending="harbor" ${busy?'disabled':''}><b>留一盏归航灯</b><span>灯留在岸上，纸船停靠这里。</span></button><button data-voyage-ending="faraway" ${busy?'disabled':''}><b>把回信送往远方</b><span>灯随纸船出发，岸边留下信箱。</span></button></div><small class="shore-choice-note">这封信只能寄出一次。两种选择会留下不同的湖畔景物。</small>`:`<button class="button compact full" id="${ready?'voyage-return-shore':complete?'voyage-next-echo':'voyage-go'}" ${busy?'disabled':''}>${complete?nextLabel:story.cta}</button>`}${complete?'<p class="shore-story-end">雾湖来信 · 已完成<span>灯号已送达。每解开一处装置里的一关，就能找到信标，接通对应的桥。</span></p>':''}`;
}

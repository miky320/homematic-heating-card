const wd=(a,b)=>({base_temperature:18,periods:[{starttime:a[0],endtime:a[1],temperature:20.5},{starttime:b[0],endtime:b[1],temperature:20.5}]});
function prof(m,we){const o={};['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY'].forEach(d=>o[d]=JSON.parse(JSON.stringify(m)));['SATURDAY','SUNDAY'].forEach(d=>o[d]=JSON.parse(JSON.stringify(we)));return o;}
const bad={base_temperature:18,periods:[{starttime:'06:00',endtime:'07:30',temperature:20},{starttime:'18:00',endtime:'21:00',temperature:20}]};
const badwe={base_temperature:18,periods:[{starttime:'07:30',endtime:'09:00',temperature:20},{starttime:'18:00',endtime:'21:00',temperature:20}]};
const mk=(id,name,addr,cur,sp,sched,maxT)=>({entity_id:id,state:'auto',last_updated:String(Date.now()),attributes:{friendly_name:name,current_temperature:cur,temperature:sp,current_humidity:41,hvac_action:'idle',preset_mode:'week_program_1',address:addr,current_schedule_profile:'P1',available_profiles:['P1','P2','P3','P4','P5','P6'],min_temp:5,max_temp:maxT,schedule_data:sched}});
window.mockHass={states:{
 'climate.wohnzimmer':mk('climate.wohnzimmer','Wohnzimmer','ABC0000001:1',20.8,20.5,prof(wd(['06:00','08:00'],['17:00','22:00']),wd(['07:00','10:00'],['17:00','22:00'])),23.5),
 'climate.schlafzimmer':mk('climate.schlafzimmer','Schlafzimmer','ABC0000002:1',20.6,20.5,prof(wd(['06:30','08:00'],['17:00','21:30']),wd(['07:30','10:00'],['17:00','21:30'])),23.5),
 'climate.bad':mk('climate.bad','Bad','ABC0000003:1',21.1,18,prof(bad,badwe),22),
},
 calls:[],
 callService(d,s,data){this.calls.push({d,s,data});console.log('CALL',d,s,JSON.stringify(data));return new Promise(r=>setTimeout(r,300));},
 callWS(m){console.log('WS',JSON.stringify(m));return Promise.resolve({response:this.states['climate.wohnzimmer'].attributes.schedule_data});}
};
const S=window.mockHass.states;
S['climate.wohnzimmer'].attributes.min_temp=5;S['climate.wohnzimmer'].attributes.target_temp_step=0.5;
S['climate.bad'].attributes.temperature=5;S['climate.bad'].attributes.preset_mode='away';S['climate.bad'].attributes.current_humidity=62;
S['climate.wohnzimmer'].attributes.hvac_action='heating';
const now=new Date(Date.now()-21*60000).toISOString();
S['binary_sensor.fenster_wohnzimmer']={state:'off',last_changed:now,last_updated:now,attributes:{}};
S['binary_sensor.fenster_schlafzimmer']={state:'off',last_changed:now,last_updated:now,attributes:{}};
S['input_boolean.bad_fenster_offen']={state:'on',last_changed:now,last_updated:now,attributes:{}};
S['timer.bad_nachlauf']={state:'idle',last_changed:now,last_updated:now,attributes:{}};
S['input_boolean.dusche_aktiv']={state:'off',last_changed:now,last_updated:now,attributes:{}};
window.mockHass.callService=function(d,s,data){this.calls.push({d,s,data});console.log('CALL',d,s,JSON.stringify(data).slice(0,160));
 if(d==='climate'&&s==='set_temperature'){const st=this.states[data.entity_id];st.attributes.temperature=data.temperature;st.last_updated=String(Date.now());}
 if(d==='climate'&&s==='set_hvac_mode'){const st=this.states[data.entity_id];st.state=data.hvac_mode;st.last_updated=String(Date.now());}
 return Promise.resolve();};

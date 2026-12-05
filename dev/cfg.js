window.CFG={rooms:[
 {entity:'climate.wohnzimmer',name:'Wohnzimmer',window:'binary_sensor.fenster_wohnzimmer'},
 {entity:'climate.schlafzimmer',name:'Schlafzimmer',window:'binary_sensor.fenster_schlafzimmer'},
 {entity:'climate.bad',name:'Bad',shower:'input_boolean.dusche_aktiv',hints:[
  {entity:'timer.bad_nachlauf',state:'active',icon:'🪟',short:'Nachlauf 18°',text:'Fenster wieder zu – 5 Minuten 18°, danach Wochenprogramm.'},
  {entity:'input_boolean.bad_fenster_offen',icon:'🪟',short:'Fenster offen',text:'Abgesenkt auf 5°, weil ein Fenster offen ist. Nach dem Schließen 5 Minuten 18°, dann Wochenprogramm.'}]}],
 away_text:'Abgesenkt auf {t}°, weil niemand zu Hause ist.'};

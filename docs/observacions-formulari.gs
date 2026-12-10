/**
 * Observacions de camp de «La neu en xifres»: crea el formulari de Google i el full de moderació.
 * Instruccions pas a pas: docs/observacions-google.md
 *
 * 1) Executa creaFormulari()  -> crea el formulari i escriu al registre l'enllaç per editar-lo.
 * 2) Al formulari, afegeix a mà la pregunta «Foto» (tipus «Pujada de fitxers», 1 fitxer, imatges, 10 MB).
 * 3) Executa preparaFull()   -> crea el full de respostes, la columna «Aprovada» i la pestanya «Publiques»,
 *                               i escriu al registre les dades per al web (enllaç i camps del formulari).
 */
var TITOL = 'Observació de neu · La neu en xifres';

function creaFormulari() {
  var form = FormApp.create(TITOL);
  form.setDescription("Has vist on comença la neu? Comparteix-ho amb la gent que hi anirà després. " +
    "Les observacions es revisen a mà abans de sortir al mapa de La neu en xifres (martiroca99.github.io/nivomarti). " +
    "No hi posis dades personals de ningú.");
  form.setCollectEmail(false);
  form.setAllowResponseEdits(false);
  form.setConfirmationMessage("Gràcies! La revisarem i sortirà al mapa de La neu en xifres en unes hores.");
  form.addDateItem().setTitle("Data de l'observació").setRequired(true);
  form.addTextItem().setTitle('Lloc').setHelpText('Cim, coll, refugi o vall').setRequired(true);
  form.addTextItem().setTitle('Latitud').setHelpText("S'omple sola si obres el formulari des del web. Format 42.3912").setRequired(true);
  form.addTextItem().setTitle('Longitud').setHelpText("S'omple sola si obres el formulari des del web. Format 2.1190").setRequired(true);
  form.addTextItem().setTitle('Cota on comença la neu (m)').setHelpText("L'altitud on comença la neu continuada, en metres").setRequired(true)
    .setValidation(FormApp.createTextValidation().requireNumberBetween(300, 3500).setHelpText('Un número entre 300 i 3500').build());
  form.addMultipleChoiceItem().setTitle('Orientació del vessant').setChoiceValues(['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO', 'No ho sé']);
  form.addMultipleChoiceItem().setTitle('Com és la neu')
    .setChoiceValues(['Pols (neu nova)', 'Humida', 'Crosta o gel', 'Transformada (de primavera)', 'Només clapes']).showOtherOption(true);
  form.addParagraphTextItem().setTitle('Comentari').setHelpText('Gruix aproximat, si cal grampons, plaques de vent, cornises…');
  form.addTextItem().setTitle('Nom o àlies (opcional)').setHelpText("Sortirà al web al costat de l'observació");
  PropertiesService.getScriptProperties().setProperty('form', form.getId());
  Logger.log('Formulari creat. Edita\'l aquí per afegir la pregunta «Foto»: ' + form.getEditUrl());
}

function preparaFull() {
  var id = PropertiesService.getScriptProperties().getProperty('form');
  if (!id) { throw new Error('Primer executa creaFormulari()'); }
  var form = FormApp.openById(id);
  var ss = SpreadsheetApp.create('Observacions de neu (respostes)');
  form.setDestination(FormApp.DestinationType.SPREADSHEET, ss.getId());
  SpreadsheetApp.flush();
  ss = SpreadsheetApp.openById(ss.getId());
  var resp = ss.getSheets().filter(function (s) { return s.getFormUrl(); })[0];
  resp.setName('Respostes');
  ss.getSheets().forEach(function (s) { if (s.getSheetId() !== resp.getSheetId()) { ss.deleteSheet(s); } });
  // Moderació: marca la casella «Aprovada» de cada observació que vulguis publicar
  resp.getRange('Z1').setValue('Aprovada').setFontWeight('bold').setBackground('#fde68a');
  resp.getRange('Z2:Z3000').setDataValidation(SpreadsheetApp.newDataValidation().requireCheckbox().build());
  resp.setFrozenRows(1);
  var pub = ss.insertSheet('Publiques');
  pub.getRange('A1').setFormula('=QUERY(Respostes!A:Z, "select * where Z = true", 1)');
  pub.getRange('A1').setNote('No editis aquesta pestanya: mostra només les files aprovades. És la que es publica al web.');

  // Dades per al web: enllaç del formulari i número de cada camp que s'omple sol
  var items = form.getItems(), r = form.createResponse(), camps = {};
  var vals = { 'Lloc': 'LLOC', 'Latitud': '42.1', 'Longitud': '1.1', 'Cota on comença la neu (m)': '1234' };
  items.forEach(function (it) {
    var v = vals[it.getTitle()];
    if (v) { r.withItemResponse(it.asTextItem().createResponse(v)); }
  });
  var url = r.toPrefilledUrl();
  Logger.log('Full de respostes: ' + ss.getUrl());
  Logger.log('Enllaç per al web (copia-ho tot i envia-ho): ' + url);
}

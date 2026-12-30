// Provide early startup messages before the full translation catalogue is available.
// self.mjs uses these fallbacks. Keep this table independent of disk and network access.
const messages = {
  en: [
    'Extract the entire ZIP into a folder before starting Cyberspace Project.',
    'The data folder is missing or cannot be written. Check the drive and write permission.',
    'This file is older. The newer version is already running.',
    'Another copy is running. Close it before starting this file.',
  ],
  de: [
    'Entpacken Sie zuerst die ganze ZIP-Datei in einen Ordner.',
    'Der Datenordner fehlt oder ist nicht beschreibbar. Prüfen Sie Laufwerk und Schreibrechte.',
    'Diese Datei ist älter. Die neuere Version läuft bereits.',
    'Eine andere Kopie läuft. Beenden Sie diese, bevor Sie die Datei starten.',
  ],
  fr: [
    'Décompressez tout le fichier ZIP dans un dossier avant de commencer.',
    'Le dossier de données est absent ou protégé. Vérifiez le disque et les droits en écriture.',
    'Ce fichier est plus ancien. La version plus récente est déjà ouverte.',
    'Fermez la copie déjà ouverte avant de lancer ce fichier.',
  ],
  es: [
    'Extraiga todo el ZIP en una carpeta antes de iniciar el programa.',
    'Falta la carpeta de datos o no se puede escribir en ella. Revise la unidad y los permisos.',
    'Este archivo es anterior. Ya se está ejecutando la versión más reciente.',
    'Cierre la otra copia antes de ejecutar este archivo.',
  ],
  pt: [
    'Extraia todo o ZIP para uma pasta antes de iniciar.',
    'A pasta de dados não existe ou não permite gravação. Verifique a unidade e as permissões.',
    'Este arquivo é mais antigo. A versão mais recente já está em execução.',
    'Feche a outra cópia antes de iniciar este arquivo.',
  ],
  it: [
    'Estrai tutto il file ZIP in una cartella prima di avviare il programma.',
    'Cartella dati assente o non scrivibile. Verifica unità e permessi.',
    'Questo file è precedente. La nuova versione è già in esecuzione.',
    'Chiudi la copia già in esecuzione prima di avviare questo file.',
  ],
  pl: [
    'Przed uruchomieniem rozpakuj cały plik ZIP do folderu.',
    'Brak folderu danych lub praw do zapisu. Sprawdź dysk i uprawnienia.',
    'To starszy plik. Nowsza wersja już działa.',
    'Zamknij działającą kopię przed uruchomieniem tego pliku.',
  ],
  tr: [
    'Başlatmadan önce ZIP dosyasının tamamını bir klasöre çıkarın.',
    'Veri klasörü yok veya yazılamıyor. Sürücüyü ve izinleri kontrol edin.',
    'Bu dosya daha eski. Daha yeni sürüm zaten çalışıyor.',
    'Bu dosyayı açmadan önce çalışan kopyayı kapatın.',
  ],
  uk: [
    'Перед запуском розпакуйте весь ZIP в окрему папку.',
    'Папка даних відсутня або недоступна для запису. Перевірте диск і права доступу.',
    'Цей файл старіший. Новіша версія вже працює.',
    'Перед запуском цього файлу закрийте іншу копію.',
  ],
  ja: [
    '起動前に ZIP 全体をフォルダーに展開してください。',
    'データフォルダーがないか、書き込めません。ドライブと権限を確認してください。',
    'このファイルは古いバージョンです。新しいバージョンが既に起動しています。',
    '実行中の別のコピーを終了してからこのファイルを開いてください。',
  ],
  zh: [
    '请先将整个 ZIP 文件解压到文件夹中。',
    '数据文件夹不存在或无法写入。请检查驱动器和写入权限。',
    '这是旧文件。较新版本已在运行。',
    '请先关闭正在运行的副本，再打开此文件。',
  ],
  hi: [
    'शुरू करने से पहले पूरी ZIP फ़ाइल एक फ़ोल्डर में निकालें।',
    'डेटा फ़ोल्डर नहीं मिला या उसमें लिखा नहीं जा सकता। ड्राइव और अनुमति जाँचें।',
    'यह फ़ाइल पुरानी है। नया संस्करण पहले से चल रहा है।',
    'यह फ़ाइल खोलने से पहले चल रही दूसरी प्रति बंद करें।',
  ],
  ar: [
    'فك ضغط ملف ZIP بأكمله في مجلد قبل التشغيل.',
    'مجلد البيانات غير موجود أو غير قابل للكتابة. تحقق من القرص وأذونات الكتابة.',
    'هذا الملف أقدم. الإصدار الأحدث يعمل بالفعل.',
    'أغلق النسخة التي تعمل الآن قبل تشغيل هذا الملف.',
  ],
}
export function warning(key) {
  const language = Intl.DateTimeFormat().resolvedOptions().locale.split('-')[0]
  return (messages[language] || messages.en)[{ archive: 0, location: 1, older: 2, running: 3 }[key]]
}

# المقاول الذكي (Sky Contracting)

نظام **أوفلاين 100%** لإدارة حصر يوميات العمال، المصاريف، دفعات الشركة، صافي الأرباح، ومستحقات العمال بعد السلف والحوافز.

## أوفلاين بالكامل — لا إنترنت مطلوب

| المكوّن | المصدر |
|--------|--------|
| الخطوط العربية (Noto Sans Arabic) | `assets/*.ttf` محلية |
| أيقونات Font Awesome | `assets/fontawesome.css` + webfonts محلية |
| Tailwind CSS | يُبنى عبر Vite محلياً (`@tailwindcss/vite`) |
| Excel / PDF | `xlsx-js-style` + `jspdf` + `html2canvas-pro` مُجمَّعة في البناء |
| التخزين | `localStorage` على الجهاز |

لا يوجد اعتماد على CDN أو Google Fonts أو Gemini API أو أي خدمة سحابية لتشغيل التطبيق.

## البنية (HTML / CSS / JS منفصلة)

```
├── index.html           # هيكل الواجهة فقط (بدون منطق مضمّن)
├── css/app.css          # أنماط التطبيق + @font-face محلية
├── js/app.js            # منطق التطبيق (Vanilla JS)
├── src/
│   ├── main.tsx         # مكتبات التصدير + Capacitor → window
│   ├── index.css        # Tailwind + ثيم الألوان
│   └── App.tsx          # غلاف React فارغ (للتصدير فقط)
├── assets/              # ض��q�^
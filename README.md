<div align="center">
  <img src="public/icon.svg" alt="SeedWave Logo" width="88" height="88" />
  <h1>SeedWave</h1>
  <p><strong>Личный P2P музыкальный сервис для Windows, iPhone, Android и Яндекс ТВ</strong></p>
</div>

---

## 📱 Подключение с телефона и браузера (Tailscale)

- **Пригласительная ссылка в общую сеть Tailscale:**
  ```text
  https://login.tailscale.com/admin/invite/iUh1m5nhMkcutFovuWo421
  ```
- **Адрес сервера SeedWave (работает по 4G/5G и любому Wi-Fi):**
  ```text
  http://100.104.180.73:3001
  ```

### Как подключиться:
1. Перейди по **[пригласительной ссылке Tailscale](https://login.tailscale.com/admin/invite/iUh1m5nhMkcutFovuWo421)** и прими приглашение в сеть.
2. Установи **Tailscale**: [iPhone (App Store)](https://apps.apple.com/app/tailscale/id1470499037) · [Android (Google Play)](https://play.google.com/store/apps/details?id=com.tailscale.ipn) · [Windows / macOS](https://tailscale.com/download).
3. Войди в Tailscale и включи подключение.
4. Открой **`http://100.104.180.73:3001`** в браузере (или установи приложение ниже).
5. **На iPhone (полноэкранное приложение):** открой в **Safari** → **Поделиться** → **На экран «Домой»** → **Добавить**.

---

## 📦 Установщики

Актуальные файлы лежат в папке [`installer/`](installer/):

| Платформа | Файл | Описание |
| :--- | :--- | :--- |
| **Windows (ПК-хост)** | `installer/SeedWave-Setup.bat` | Установка Node.js + Tailscale, запуск узла-сервера с автосинхронизацией библиотеки и автообновлением. |
| **Android (Смартфон)** | `installer/SeedWave.apk` | Полноэкранный режим Edge-to-Edge, iPhone Dynamic Island, жесты «Назад», нативная шторка «Поделиться», автопоиск серверов. |
| **Яндекс ТВ / Android TV** | `installer/SeedWave-TV.apk` | Адаптация под пульт D-Pad, умная «Моя волна», вход по 4-значному коду, голосовое управление. |

---

## 🔑 Ключ для новых ПК-узлов (Tailscale Auth Key)

> [!IMPORTANT]
> Репозиторий **приватный**. Ключ используется для автоматического подключения новых ПК-серверов без ручной настройки.

```text
tskey-auth-kSMmzAP85F11CNTRL-wNz9WB4L1Y7qa22H9FTrX7e6LrdrXj7ZJ
```

1. В SeedWave (под админом **`injAst`**) открой **Настройки → Ключ быстрого подключения** и сохрани ключ.
2. Скачай **`SeedWave-Setup.bat`** и запусти на новом ПК — узел сам подключится к сети и синхронизирует всю базу.

> Когда ключ истечёт (через 90 дней), создай новый **Reusable** ключ в [Tailscale Admin → Keys](https://login.tailscale.com/admin/settings/keys).

---

## ✨ Возможности

- **Моя волна** — умный поток с фильтрами (*Микс, Незнакомое, Спокойнее, Бодрее, Русское, Иностранное, Ещё не слышал*), портретами артистов, синхронными текстами песен, авто-выравниванием громкости и бесшовным crossfade.
- **Итоги года 2026** — интерактивные сторис с викториной артиста года, 3D-картой архетипа, плейлистом года и экспортом PNG-постера.
- **P2P Mesh-кластер** — синхронизация аккаунтов, лайков, плейлистов, обложек и треков между всеми ПК-узлами + авто-наблюдатель папки `Downloads\Music`.
- **Комнаты и Handoff** — совместное прослушивание в реальном времени и мгновенная передача трека между ПК, телефоном и ТВ.
- **Админ-панель** — управление пользователями, треками и авторами, массовое удаление повторов, бэкап/восстановление JSON и принудительное обновление кластера.

---

## 🛠️ Запуск и пересборка (для разработчика)

```powershell
git clone https://github.com/injAst/SeedWave.git
cd SeedWave
npm install
npm run build
node server/index.js
```

Для повседневного запуска на ПК используй **`Start-SeedWave.bat`**.

- **Пересборка Windows-установщика:** `node installer/build-installer.mjs`
- **Пересборка Android APK:** `powershell -ExecutionPolicy Bypass -File android-app/build-apk.ps1`
- **Пересборка Яндекс ТВ APK:** `powershell -ExecutionPolicy Bypass -File android-tv-app/build-tv-apk.ps1`

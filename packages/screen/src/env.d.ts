/** Адреса сторінки пульта для QR-коду; підставляє vite.config.ts. */
declare const __CONTROLLER_URL__: string;
/** LAN-адреса комп'ютера з dev-сервером (порожньо в продакшн-збірці); див. net/peerjsHost.ts. */
declare const __LAN_IP__: string;
declare const __ASSET_V__: string;
/** Ідентифікатор збірки, спільний з пультом (пункт 1.1-17). */
declare const __BUILD_ID__: string;
/** Рядки згадок з реєстру асетів для екрана «Подяки й ліцензії» (пункт 1.1-21). */
declare const __CREDITS__: string[];

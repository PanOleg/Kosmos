import type { ClassId } from '@horizon/sim/protocol';
import { t, type ClassText } from './i18n';

/**
 * Назви, ролі й підписи класів на пульті — чинною мовою (пункт 2-13): кожне звертання
 * читає словник, тож після зміни мови картки й кнопка здібності говорять новою.
 * Чисті дані: модуль читають і тести в Node.
 */
export const CLASS_META: Readonly<Record<ClassId, ClassText>> = new Proxy(
  {} as Record<ClassId, ClassText>,
  { get: (_, k) => t.classes[k as ClassId] },
);

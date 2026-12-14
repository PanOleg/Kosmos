import type { ClassId } from '@horizon/sim/protocol';

/** Назви, значки й підписи класів на пульті. Чисті дані: модуль читають і тести в Node. */
export const CLASS_META: Record<
  ClassId,
  { name: string; role: string; ability: string; about: string }
> = {
  assault: {
    name: 'Штурмовик',
    role: 'Шкода',
    ability: 'Перевантаження',
    about: 'Гвинтівка. Здібність: удвічі швидша стрільба на 5 с',
  },
  engineer: {
    name: 'Інженер',
    role: 'Захист',
    ability: 'Щит',
    about: 'Дробовик впритул, багато здоров’я. Здібність: щит-сфера всім поруч',
  },
  medic: {
    name: 'Медик',
    role: 'Підтримка',
    ability: 'Лікувальне поле',
    about: 'Пістолет. Здібність: лікує всіх поруч; піднімає дешевше',
  },
  tech: {
    name: 'Технік',
    role: 'Контроль',
    ability: 'ЕМІ',
    about: 'Дуга б’є по трьох. Здібність: глушить ворогів, дрони падають',
  },
  kid: {
    name: 'Малюк',
    role: 'Для найменших',
    ability: '',
    about: 'Броню не пробити: не падає. Просто бігай — стріляє сам',
  },
};

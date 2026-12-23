export const mapNames = {local:'Квартал', world:'Світ', usa:'США', europe:'Європа', asia:'Азія'}
export type BoardMap = keyof typeof mapNames
export const mapIds = Object.keys(mapNames) as BoardMap[]

// Keys are permanent board cell IDs. Only purchasable cards change their artwork.
type Destination = readonly [city:string, landmark:keyof typeof landmarks]
export const destinations: Record<BoardMap,Partial<Record<number,Destination>>> = {
  local: {},
  world: {
    1:['Каїр','pyramid'], 3:['Марракеш','dome'], 5:['Ріо','palm'],
    6:['Ліма','mountain'], 8:['Куско','mountain'], 9:['Гавана','palm'],
    11:['Київ','dome'], 12:['Афіни','temple'], 13:['Рим','arch'], 14:['Прага','castle'],
    15:['Сідней','sails'], 16:['Сеул','tower'], 18:['Кіото','pagoda'], 19:['Пекін','gate'],
    21:['Делі','dome'], 23:['Бангкок','pagoda'], 24:['Дубай','spire'], 25:['Торонто','tower'],
    26:['Чикаго','skyline'], 27:['Маямі','palm'], 28:['Лондон','clock'], 29:['Нью-Йорк','empire'],
    31:['Берлін','gate'], 32:['Лісабон','bridge'], 34:['Париж','eiffel'], 35:['Стамбул','dome'],
    37:['Гонконг','skyline'], 39:['Токіо','tower'],
  },
  usa: {
    1:['Остін','skyline'], 3:['Даллас','tower'], 5:['Денвер','mountain'],
    6:['Тампа','palm'], 8:['Орландо','castle'], 9:['Маямі','palm'],
    11:['Сіетл','tower'], 12:['Портленд','bridge'], 13:['Салем','dome'], 14:['Такома','mountain'],
    15:['Гонолулу','palm'], 16:['Мемфіс','pyramid'], 18:['Нашвілл','skyline'], 19:['Атланта','spire'],
    21:['Фінікс','mountain'], 23:['Ріно','mountain'], 24:['Лас-Вегас','eiffel'], 25:['Х’юстон','skyline'],
    26:['Детройт','bridge'], 27:['Чикаго','empire'], 28:['Сент-Луїс','arch'], 29:['Медісон','dome'],
    31:['Бостон','clock'], 32:['Ричмонд','temple'], 34:['Вашингтон','dome'], 35:['Сан-Дієго','palm'],
    37:['Малібу','palm'], 39:['Нью-Йорк','empire'],
  },
  europe: {
    1:['Порту','bridge'], 3:['Лісабон','tower'], 5:['Мадрид','arch'],
    6:['Прага','castle'], 8:['Краків','clock'], 9:['Варшава','empire'],
    11:['Осло','sails'], 12:['Рига','clock'], 13:['Таллінн','castle'], 14:['Гельсінкі','dome'],
    15:['Відень','dome'], 16:['Афіни','temple'], 18:['Рим','arch'], 19:['Мілан','castle'],
    21:['Цюрих','mountain'], 23:['Берн','clock'], 24:['Женева','sails'], 25:['Брюссель','arch'],
    26:['Гамбург','sails'], 27:['Мюнхен','castle'], 28:['Кельн','bridge'], 29:['Берлін','gate'],
    31:['Львів','clock'], 32:['Одеса','temple'], 34:['Київ','dome'], 35:['Дублін','bridge'],
    37:['Лондон','clock'], 39:['Париж','eiffel'],
  },
  asia: {
    1:['Ханой','pagoda'], 3:['Дананг','bridge'], 5:['Пхукет','palm'],
    6:['Делі','arch'], 8:['Агра','dome'], 9:['Мумбаї','gate'],
    11:['Кобе','mountain'], 12:['Осака','castle'], 13:['Кіото','pagoda'], 14:['Нара','gate'],
    15:['Бангкок','pagoda'], 16:['Алмати','mountain'], 18:['Астана','tower'], 19:['Ташкент','dome'],
    21:['Доха','sails'], 23:['Маскат','dome'], 24:['Дубай','spire'], 25:['Маніла','palm'],
    26:['Пусан','bridge'], 27:['Сеул','tower'], 28:['Тайбей','spire'], 29:['Сінгапур','skyline'],
    31:['Пекін','gate'], 32:['Шанхай','tower'], 34:['Гонконг','skyline'], 35:['Макао','arch'],
    37:['Йокогама','sails'], 39:['Токіо','tower'],
  },
} as const

// Silhouettes for the 80 × 44 city prints.
export const landmarks = {
  pyramid:'M0 42 18 16 26 29 16 42ZM20 42 51 3 80 42Z',
  dome:'M6 42V15l3-7 3 7v27h6V28h4C20 13 37 15 40 3c3 12 20 10 18 25h4v14h6V15l3-7 3 7v27H46V32q-6-10-12 0v10Z',
  palm:'M12 42q20-18 13-25L9 26q1-10 13-12L6 12q8-9 18-1Q23 3 32 2l-3 9Q43 4 46 12l-14 3q12 5 8 15L30 19q3 12-10 23ZM54 42l5-16-11 4q2-8 11-7l-4-8 8 6q8-7 13-1l-10 4q8 1 8 9l-10-6-4 15Z',
  mountain:'M0 41 18 16l7 8L42 2l16 23 7-10 15 26ZM29 24l9-5 4 5 4-7 9 8L42 6Z',
  temple:'M4 40h72v3H4zm4-6h64v5H8zm5-14h6v14h-6zm12 0h6v14h-6zm12 0h6v14h-6zm12 0h6v14h-6zm12 0h6v14h-6zM6 18v-4L40 3l34 11v4Z',
  arch:'M8 42C14-9 66-9 72 42h-7C58-1 22-1 15 42Z',
  castle:'M9 42V21H6L15 8l9 13h-3v8h7V17h-3L34 3l9 14h-3v5h10v7h8v-9h-3l9-12 9 12h-3v22H46v-7a6 6 0 0 0-12 0v7Z',
  sails:'M3 37h74l-7 5H10ZM20 35 5 12q22 4 29 23Zm16 0L26 2q20 7 22 24l-5 9Zm10 0q8-20 27-22L60 35Z',
  tower:'M32 43l5-22-10-5v-4h11l2-12 2 12h11v4l-10 5 5 22ZM7 42V29h9v-7h5v20Zm51 0V25h9v8h7v9Z',
  pagoda:'M15 42v-6H3l20-7v-4H10l18-8v-3H16L40 2l24 12H52v3l18 8H57v4l20 7H65v6H46v-6H34v6ZM33 14v4h14v-4Zm-5 11v4h24v-4Z',
  gate:'M7 43V15H2L40 3l38 12h-5v28H60V24H20v19ZM22 16h36v-3H22Z',
  spire:'M32 42V25h4V12h3L41 0l2 14h3v7h4v21ZM4 42V24h10v-7h5v12h8v13Zm51 0V29h5V18l10 6v9h6v9Z',
  skyline:'M1 43V29h7V18h9v25h4V25h8V9l11-4v38h4V16h12v27h4V28h5V13h8v18h6v12ZM32 13v19h2V13Zm15 7v3h6v-3Zm0 6v3h6v-3Z',
  empire:'M4 42V26h8v-7h9v23h6V24h4V14h5V8h3l1-8 2 8h3v6h5v10h3v18h6V18h10v13h7v11ZM36 18v19h2V18Zm6 0v19h2V18Z',
  clock:'M2 42V29h5v-8l4 8h9V14l9-13 9 13v15h27l5-10v10h7v13ZM29 16a5 5 0 1 0 .01 0ZM9 34v5h5v-5Zm35 0v5h5v-5Zm12 0v5h5v-5Z',
  bridge:'M0 29h80v5H0ZM16 29V6h5v23Zm43 0V6h5v23ZM0 22 16 8v4L0 26Zm21-14q19 26 38 0v5q-19 26-38 0Zm43 0 16 14v4L64 12ZM16 34h5v9h-5zm43 0h5v9h-5Z',
  eiffel:'M16 42 24 32h-3v-3h5l7-11h-3v-3h5l4-14h2l4 14h5v3h-3l7 11h5v3h-3l8 10H52q-12-16-24 0ZM34 29h12l-6-11Z',
}

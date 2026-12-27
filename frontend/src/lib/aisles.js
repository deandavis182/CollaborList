// Groups a shopping list the way a shop is laid out. Words are matched whole (plurals included),
// longest phrase first, so "coconut milk" is pantry and "milk" is dairy.
const AISLES = [
  ['Produce', '🥬', 'apple banana avocado tomato potato onion garlic ginger lettuce spinach kale salad cucumber pepper carrot broccoli cauliflower mushroom zucchini courgette aubergine eggplant lemon lime orange grape strawberry blueberry raspberry berry melon watermelon pineapple mango pear peach plum kiwi herb basil cilantro coriander parsley mint celery corn asparagus cabbage sweet_potato spring_onion scallion green_bean fruit vegetable veg squash pumpkin beet radish leek arugula rocket'],
  ['Bakery', '🥖', 'bread bagel baguette bun roll croissant muffin tortilla wrap pita naan sourdough cake pastry donut english_muffin'],
  ['Dairy & eggs', '🥛', 'milk egg butter cheese yogurt yoghurt cream sour_cream cream_cheese mozzarella parmesan cheddar feta oat_milk almond_milk soy_milk creamer cottage_cheese half_and_half'],
  ['Meat & fish', '🥩', 'chicken beef pork steak bacon sausage ham turkey lamb mince ground_beef fish salmon tuna_steak shrimp prawn cod chicken_thigh chicken_breast salami deli tofu'],
  ['Pantry', '🥫', 'pasta rice noodle flour sugar salt oil olive_oil vinegar sauce soy_sauce pasta_sauce tomato_sauce hot_sauce ketchup mustard mayo mayonnaise bean lentil chickpea soup stock broth spice cinnamon cumin cereal oat oatmeal granola honey jam peanut_butter nut almond cashew tuna canned_tomato coconut_milk chip crisp cracker cookie biscuit chocolate snack popcorn salsa hummus black_pepper syrup baking_powder yeast vanilla quinoa couscous'],
  ['Frozen', '🧊', 'frozen ice_cream ice frozen_pea frozen_pizza frozen_fruit popsicle'],
  ['Drinks', '🧃', 'water sparkling_water juice orange_juice soda cola coffee coffee_bean tea beer wine kombucha lemonade tonic seltzer'],
  ['Household', '🧻', 'paper_towel toilet_paper tissue dish_soap detergent laundry_detergent bleach sponge trash_bag bin_bag bin_liner foil cling_film plastic_wrap ziploc battery light_bulb cleaner dishwasher_tablet dishwasher_pod napkin candle softener'],
  ['Personal care', '🧴', 'shampoo conditioner soap toothpaste toothbrush deodorant razor lotion sunscreen floss body_wash hand_soap makeup cotton_bud vitamin ibuprofen paracetamol plaster bandage tampon pad moisturiser'],
  ['Baby & pets', '🐾', 'diaper nappy wipe formula baby_food dog_food cat_food cat_litter pet_food dog_treat'],
]
const OTHER = { name: 'Everything else', icon: '🧺' }
const singular = (w) => (w.endsWith('ies') ? `${w.slice(0, -3)}y` : /(oes|shes|ches|xes|sses)$/.test(w) ? w.slice(0, -2) : /[^s]s$/.test(w) ? w.slice(0, -1) : w)
const LOOKUP = new Map(AISLES.flatMap(([name, icon, words]) => words.split(' ').map((w) => [w.split('_').map(singular).join(' '), { name, icon }])))

export function aisleOf(text) {
  const words = text.toLowerCase().replace(/[^\p{L}\s]/gu, ' ').split(/\s+/).filter(Boolean).map(singular)
  if (words[0] === 'frozen') return LOOKUP.get('frozen')
  for (const size of [3, 2, 1]) {
    // Prefer the last match: in "tomato soup" the noun at the end decides.
    for (let i = words.length - size; i >= 0; i--) {
      const hit = LOOKUP.get(words.slice(i, i + size).join(' '))
      if (hit) return hit
    }
  }
  return OTHER
}

export function groupByAisle(items) {
  const order = [...AISLES.map((a) => a[0]), OTHER.name]
  const groups = new Map()
  for (const item of items) {
    const a = aisleOf(item.text)
    if (!groups.has(a.name)) groups.set(a.name, { ...a, items: [] })
    groups.get(a.name).items.push(item)
  }
  return [...groups.values()].sort((x, y) => order.indexOf(x.name) - order.indexOf(y.name))
}

// Only sort by aisle when the list actually looks like shopping.
export const looksLikeGroceries = (items) => items.length >= 3 && items.filter((i) => aisleOf(i.text) !== OTHER).length >= items.length * 0.5

// Things ticked off before that are not on the list now, most frequent first.
export function regulars(items, { limit = 10, before = Infinity } = {}) {
  const key = (t) => t.trim().toLowerCase()
  // Things on the list now, or ticked off on this shopping trip, are not suggestions.
  const open = new Set(items.filter((i) => !i.completed || new Date(i.completed_at).getTime() > before).map((i) => key(i.text)))
  const seen = new Map()
  for (const i of items) {
    if (!i.completed || open.has(key(i.text))) continue
    const e = seen.get(key(i.text)) || { text: i.text, count: 0, last: '' }
    e.count += 1
    if ((i.completed_at || '') > e.last) e.last = i.completed_at || ''
    seen.set(key(i.text), e)
  }
  return [...seen.values()].sort((a, b) => b.count - a.count || b.last.localeCompare(a.last)).slice(0, limit)
}

// 116 queries added to the original 30, all written without looking at the deals. The last line was added
// because only 85 of the first 120 had a relevant deal; the target of 100 was fixed beforehand.
// The benchmark is the first 100, in this order, that have at least one relevant deal.
import { Q as original } from "./search-queries.mjs";
const added = `McDonald's|Burger King|Subway|Pizza Hut|Domino's|LiHO|KOI The|Gong Cha|CHAGEE|Mixue|Toast Box|Ya Kun|Old Chang Kee|Jollibee|Popeyes|Shake Shack|Tim Hortons|Kopitiam|Genki Sushi|Swensen's
food in Orchard|dinner in Bugis|lunch at Jewel Changi|deals in Jurong East|cafes in Tiong Bahru|food at Bedok|things to do in Sentosa|Marina Bay activities|eat in Clementi|food in Woodlands|Punggol food|Chinatown food
1-for-1 burgers|1-for-1 main course|1-for-1 coffee|free food|free drinks|50% off|buffet promotion|birthday freebies|student discount|meals under $10|cheap snacks under $5|credit card dining deals|opening special
bubble tea|fried chicken|ramen|Korean BBQ|hotpot|pizza|pasta|dim sum|laksa|chicken rice|nasi lemak|bak kut teh|croissant|donuts|mochi|yogurt|salad bowl|seafood|burger|cocktails|brunch|halal food|vegetarian food|Thai food|Indian food|Mexican food
museum exhibition|concert or live music|movie tickets|theme park tickets|night market|pop-up event|workshop to join|outdoor activities|sports or fitness class|arcade or games|book fair|warehouse sale
massage or spa|haircut or beauty|shoes and clothes sale|skincare|travel or staycation deals|electronics discount|gifts for a friend
ice cream|coffee|cake|tea|breakfast deals|lunch set|dinner for two|family meal|snacks|sandwich|noodles|rice bowl|chocolate|beer promotion|free entry|limited time promotion|new outlet|weekend plans|festive celebration|app exclusive deal|curry|chicken wings|Korean food|Western food|Chinese food|art and craft`.split(/[|\n]/);
export const Q = [...original.map(([, q]) => q), ...added.map((s) => s.trim())];

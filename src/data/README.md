# us-zips.tsv

US ZIP codes with their town, state and approximate coordinates, one row per ZIP:
`zip<TAB>town<TAB>state<TAB>lat<TAB>lng`. Used server-side (src/server/zips.ts) to recognize the
town a visitor types on /launch and whether deals are nearby.

Data © GeoNames (https://www.geonames.org/), licensed under Creative Commons Attribution 4.0
(https://creativecommons.org/licenses/by/4.0/), via the conversion at
https://github.com/zauberware/postal-codes-json-xml-csv. Reduced to the columns above.

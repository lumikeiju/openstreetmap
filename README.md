<!-- @format -->

# OpenStreetMap

A collection of guides, Overpass queries, map visualizations, browser userscripts, and artwork for [OpenStreetMap](https://www.openstreetmap.org/).

For maintained JOSM tagging presets, validator rules, and paint styles, see [Saarelai](https://github.com/lumikeiju/saarelai).

## Guides

- [King County DSM](guides/king_county_dsm.md) — Clip a `.tif` raster in QGIS and import it into JOSM as an imagery layer.

## Queries

Overpass queries for checking OpenStreetMap data quality.

### Addresses

- [City](queries/qa/addresses/city.overpassql) — Flag unexpected `addr:city` values in Seattle.
- [State](queries/qa/addresses/state.overpassql) — Flag `addr:state` values other than `WA` in Washington.
- [Country](queries/qa/addresses/country.overpassql) — Flag `addr:country` values other than `US` in the United States.

### Public transport

- [Platforms on roads](queries/qa/public_transport/platform_on_roadway.overpassql) — Find platform nodes on highways other than footways and cycleways.
- [Stop positions not on a way](queries/qa/public_transport/stop_position_not_on_roadway.overpassql) — Find stop-position nodes that are not part of any way.
- [Stop position roles](queries/qa/public_transport/stop_position_role.overpassql) — Find stop positions without an accepted stop role in the checked transit routes.

## Visualizations

- [Winter Service](visualizations/winter_service) — Map `winter_service` tags and priorities on roads.

To use a visualization, paste the file contents into [Ultra](https://overpass-ultra.us/), navigate to the area you want to see, and click **Run**. See the [MapLibre Style Specification](https://maplibre.org/maplibre-style-spec/) to customize the map styling.

## Userscripts

- [better-newkeys](userscripts/better-newkeys.user.js) — Customize the Overpass server, theme, and table font on [OSM Latest Keys](https://osm.janmichel.eu/taginfo/newkeys.htm), and keep track of keys you’ve already reviewed.

## Resources

### Icons

#### [OSM Heart](resources/icons/osmheart) and [OSM Pin](resources/icons/osmpin)

<img src="resources/icons/osmheart/osmheart_128.png" width="128" height="128" alt="OpenStreetMap-themed icon in a heart shape."> <img src="resources/icons/osmpin/osmpin_128.png" width="128" height="128" alt="OpenStreetMap-themed icon in a pin shape.">

Wikimedia Commons: [OSM Heart](https://commons.wikimedia.org/wiki/File:OSM_Heart.svg) · [OSM Pin](https://commons.wikimedia.org/wiki/File:OSM_Pin.svg)

#### [LGBTQ+](resources/icons/lgbtq)

<img src="resources/icons/lgbtq/osmheart_lgbtq_horizontal_128.png" width="96" height="96" alt="OpenStreetMap-themed icon in a heart shape with a horizontal pride flag overlay."> <img src="resources/icons/lgbtq/osmheart_lgbtq_slanted_128.png" width="96" height="96" alt="OpenStreetMap-themed icon in a heart shape with a slanted pride flag overlay."> <img src="resources/icons/lgbtq/osmpin_lgbtq_horizontal_128.png" width="96" height="96" alt="OpenStreetMap-themed icon in a pin shape with a horizontal pride flag overlay."> <img src="resources/icons/lgbtq/osmpin_lgbtq_slanted_128.png" width="96" height="96" alt="OpenStreetMap-themed icon in a pin shape with a slanted pride flag overlay.">

Wikimedia Commons: [Heart (horizontal)](https://commons.wikimedia.org/wiki/File:OSM_Heart_Horizontal_Pride.svg) · [Heart (slanted)](https://commons.wikimedia.org/wiki/File:OSM_Heart_Slanted_Pride.svg) · [Pin (horizontal)](https://commons.wikimedia.org/wiki/File:OSM_Pin_Horizontal_Pride.svg) · [Pin (slanted)](https://commons.wikimedia.org/wiki/File:OSM_Pin_Slanted_Pride.svg)

### [Street light illustrations](resources/light_source_illustrations)

Also available on [Wikimedia Commons](https://commons.wikimedia.org/wiki/Category:Drawings_of_street_lights).

Color temperature illustrations for [`light:colour`](https://wiki.openstreetmap.org/wiki/Key:light:colour):

<img src="resources/light_source_illustrations/light_colour_2700_k.svg" width="128" height="128" alt="Light color temperature 2700K"> <img src="resources/light_source_illustrations/light_colour_3000_k.svg" width="128" height="128" alt="Light color temperature 3000K"> <img src="resources/light_source_illustrations/light_colour_3500_k.svg" width="128" height="128" alt="Light color temperature 3500K">

<img src="resources/light_source_illustrations/light_colour_4000_k.svg" width="128" height="128" alt="Light color temperature 4000K"> <img src="resources/light_source_illustrations/light_colour_4500_k.svg" width="128" height="128" alt="Light color temperature 4500K"> <img src="resources/light_source_illustrations/light_colour_6000_k.svg" width="128" height="128" alt="Light color temperature 6000K">

Light count illustrations for [`light:count`](https://wiki.openstreetmap.org/wiki/Key:light:count):

<img src="resources/light_source_illustrations/light_count_1.svg" width="128" height="128" alt="Light count 1"> <img src="resources/light_source_illustrations/light_count_2.svg" width="128" height="128" alt="Light count 2">

## License

See [LICENSE](LICENSE) for the repository license.

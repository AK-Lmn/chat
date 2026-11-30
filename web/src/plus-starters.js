// The sentences the + menu chips put in the composer. Each one ends where the person types the last word, and the finished
// sentence is understood as is: Website by the build router (asksToBuild), Search by parseSearchCommand and Maps by
// parseMapsCommand, Weather by parseWeatherCommand (test/menu-starters.test.js). Maps starts "Find place " because "Directions from here to " sent the
// word "here" to the map service as a place name, and a route needs two places, so one more word could not finish it.
export const STARTERS = {
  website: 'Make me a website about ',
  search: 'Search the web for ',
  maps: 'Find place ',
  weather: "What's the weather in ",
};

import { voices } from "./realtime.js";

// Browsing categories based on sound, not metadata from the API.
const female = new Set(["alloy", "coral", "marin", "sage", "shimmer"]);

export function createVoicePicker(select) {
  for (const group of ["Female", "Male"]) {
    const section = document.createElement("optgroup");
    section.label = group;
    const heading = document.createElement("legend");
    heading.textContent = group;
    section.append(heading);
    for (const voice of [...voices].sort()) {
      if (female.has(voice) !== (group === "Female")) continue;
      const name = voice[0].toUpperCase() + voice.slice(1);
      section.append(new Option(name, voice));
    }
    select.append(section);
  }
  select.value = "marin";
}

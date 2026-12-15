import { voices } from "./realtime.js";

// Browsing categories based on sound, not metadata from the API.
const female = new Set(["alloy", "coral", "marin", "sage", "shimmer"]);

export const voiceGroups = ["Female", "Male"].map((group) => ({
  group,
  choices: voices
    .filter((voice) => female.has(voice) === (group === "Female"))
    .sort(),
}));

export function voiceName(voice) {
  return voice[0].toUpperCase() + voice.slice(1);
}

export function createVoicePicker(select) {
  for (const { group, choices } of voiceGroups) {
    const section = document.createElement("optgroup");
    section.label = group;
    const heading = document.createElement("legend");
    heading.textContent = group;
    section.append(heading);
    for (const voice of choices)
      section.append(new Option(voiceName(voice), voice));
    select.append(section);
  }
  select.value = "marin";
}

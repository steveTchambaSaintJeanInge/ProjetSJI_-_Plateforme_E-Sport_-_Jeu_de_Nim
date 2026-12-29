// let T_creationSalonButton = document.getElementById("creer_un_salon");
// let T_salonPopUp = document.getElementById("home_popUp_container_2");

// T_creationSalonButton.addEventListener("click", function() {
//     T_salonPopUp.style.display = "flex";
//     T_salonPopUp.style.animation = "popUpAnimation 0.5s ease-in-out forwards";
// });

// let T_closeSalonPopUpButton = document.getElementById("salon_popUp_reset_button");
// T_closeSalonPopUpButton.addEventListener("click", function() {
//     T_salonPopUp.style.animation = "popDownAnimation 0.5s ease-in-out forwards";
//     T_salonPopUp.style.display = "none";
// });
//export function initSalonPopUp(root) { same here, recognise the peer service initialised too here so as to collect peer id
export function initSalonPopUp(root, peerService, createSalon) {
    const openButton = root.querySelector("#creer_un_salon");
    const popup = root.querySelector("#home_popUp_container_2");
    const closeButton = root.querySelector("#salon_popUp_reset_button");
    const createRoomCommandKey = root.querySelector("#create_room_command_key");

    //for Salon creation
    const form = popup ? popup.querySelector("#salon_popUp_inner_right form") : null;
    const creationMessage = root.querySelector("#salon_creation_message");

    //lets work on collecting the peer Id and displaying it
    const invitationCode = root.querySelector("#invitation_code");

    if (!openButton || 
        !popup || 
        !closeButton || 
        !invitationCode ||
        !form || 
        !creationMessage ||
        !peerService ||
        !createRoomCommandKey ||
        typeof createSalon !== "function"
    ) {
        throw new Error("Salon popup elements or creation callback are missing.");
    }

    openButton.addEventListener("click", function () {
        invitationCode.textContent = peerService.isConnected
    ? "The invitation link appears after creating the salon."
    : "P2P connection in progress...";

        popup.style.display = "flex";
    });

    createRoomCommandKey.textContent = "Alt + N";
    const settingGroups = form.querySelectorAll("[data-setting-group]");
    const settingsSummary = root.querySelector("#salon_settings_summary");
    const selectedSettings = {};
    const settingLabels = {
        turnTimerSeconds: "Temps limite par tour",
        disconnectGraceSeconds: "Délai de déconnexion"
    };

    if (settingGroups.length === 0 || !settingsSummary) {
        throw new Error("Salon setting controls or summary are missing.");
    }

    function updateSettingsSummary() {
        const summaryParts = [];

        settingGroups.forEach(function (group) {
            const settingName = group.dataset.settingGroup;
            const selectedOption = group.querySelector(
                "[data-setting-option].is-selected"
            );

            if (selectedOption) {
                summaryParts.push(
                    settingLabels[settingName] + " : " +
                    selectedSettings[settingName] + " secondes"
                );
            }
        });

        settingsSummary.textContent = summaryParts.join(" | ");
    }

    settingGroups.forEach(function (group) {
        const settingName = group.dataset.settingGroup;
        const options = group.querySelectorAll("[data-setting-option]");

        if (!settingLabels[settingName] || options.length === 0) {
            throw new Error('Invalid salon setting group "' + settingName + '".');
        }

        const selectedOption = group.querySelector(
            "[data-setting-option].is-selected"
        );

        if (!selectedOption) {
            throw new Error('No default option is selected for "' + settingName + '".');
        }

        selectedSettings[settingName] = Number(selectedOption.dataset.value);

        options.forEach(function (option) {
            option.addEventListener("click", function () {
                options.forEach(function (candidate) {
                    const isSelected = candidate === option;
                    candidate.classList.toggle("is-selected", isSelected);
                    candidate.setAttribute("aria-pressed", String(isSelected));
                });

                selectedSettings[settingName] = Number(option.dataset.value);
                updateSettingsSummary();
            });
        });
    });

    updateSettingsSummary();

    form.addEventListener("submit", function(event) {
        event.preventDefault();

        try {
            const salon = createSalon(selectedSettings);
            const inviteUrl = new URL(window.location.href);
            inviteUrl.hash = 
                "join=" + encodeURIComponent(salon.id) +
                "&host=" + encodeURIComponent(salon.hostPeerId);
            
            invitationCode.textContent = inviteUrl.toString();
            creationMessage.textContent = "Salon created. Copy the invitation link.";
        } catch (error) {
            console.error("Unable to create salon.", error);
            creationMessage.textContent = error instanceof Error ? error.message : "Unable to create salon.";
        }
    });

    closeButton.addEventListener("click", function() {
        popup.style.display = "none";
    });
}
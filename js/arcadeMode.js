// let T_arcade_mode_btn = document.getElementById("lancer_arcade");
// let T_home_popUp_container_1 = document.getElementById("home_popUp_container_1");
// let T_arcade_mode_close_btn = document.getElementById("arcade_mode_popUp_clossing_button");

// T_arcade_mode_btn.addEventListener("click", function(rep) {
//     T_home_popUp_container_1.style.display = "flex";
// });

// T_arcade_mode_close_btn.addEventListener("click", function(rep) {
//     T_home_popUp_container_1.style.display = "none";
// });
export function initArcadeMode(root) {
    const openButton = root.querySelector("#lancer_arcade");
    const popup = root.querySelector("#home_popUp_container_1");
    const closeButton = root.querySelector("#arcade_mode_popUp_clossing_button");

    if (!openButton || !popup || !closeButton) {
        throw new Error("Arcade popup elements are missing from the home view.");
    }

    openButton.addEventListener("click", function (){
        popup.style.display = "flex";
    });

    closeButton.addEventListener("click", function() {
        popup.style.display = "none";
    });
}
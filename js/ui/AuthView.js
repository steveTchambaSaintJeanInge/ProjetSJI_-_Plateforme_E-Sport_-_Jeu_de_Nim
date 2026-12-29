//UI controleur pour le auth.html - NO STOCKING NI HASHING ICI, juste le DOM et le cokie session service
export class AuthView {
    static PRESET_AVATARS = [
        {id: "avatar1", label: "Eyang", src: "assets/avatars/avatar1.jpeg"},
        {id: "avatar2", label: "Jerry", src: "assets/avatars/avatar2.jpeg"},
        {id: "avatar3", label: "Assep", src: "assets/avatars/avatar3.jpeg"},
        {id: "avatar4", label: "Bengo", src: "assets/avatars/avatar4.jpeg"},
        {id: "avatar5", label: "Lucie", src: "assets/avatars/avatar5.jpeg"},
        {id: "avatar6", label: "Steph", src: "assets/avatars/avatar6.jpeg"}
    ];

    constructor(authService, root = document) {
        this.auth = authService;
        this.root = root;
        this.selectedAvatar = AuthView.PRESET_AVATARS[0].id;
        this.uploadedAvatarDataUrl = null;
        this._bound = false;
    }

    init() {
        this._cacheElements();
        this._renderAvatarPicker();
        this._bindEvents();
        this.renderQuickProfiles();

        const currentUser = this.auth.getUser();
        this.renderSession(currentUser);
    }

    _cacheElements() {
        this.quickListEl = this.root.querySelector("[data_auth_quick_list]");
        this.sessionBoxEl = this.root.querySelector("[data_auth_session]");
        this.logoutBtn = this.root.querySelector("[data_auth_logout]");
        this.feedbackEl = this.root.querySelector("[data_auth_feedback]");

        this.loginForm = this.root.querySelector("[data_auth_login_form]");
        this.loginNameInput = this.root.querySelector("[data_auth_login_name]");
        this.loginPinInput = this.root.querySelector("[data_auth_login_pin]");
        this.loginRememberInput = this.root.querySelector("[data_auth_login_remember]");

        this.registerForm = this.root.querySelector("[data_auth_register_form]");
        this.registerNameInput = this.root.querySelector("[data_auth_register_name]");
        this.registerDisplayInput = this.root.querySelector("[data_auth_register_display]");
        this.registerPinInput = this.root.querySelector("[data_auth_register_pin]");
        this.registerRememberInput = this.root.querySelector("[data_auth_register_remember]");
        this.avatarGridEl = this.root.querySelector("[data_auth_avatars]");
        this.avatarFileInput = this.root.querySelector("[data_auth_avatar_file]");
        this.avatarPreviewEl = this.root.querySelector("[data_auth_avatar_preview]");
    }

    _renderAvatarPicker() {
        if (!this.avatarGridEl) {
            return;
        }

        this.avatarGridEl.innerHTML = "";
        const avatars = AuthView.PRESET_AVATARS;

        for(let i = 0; i < avatars.length; i++) {
            const avatar = avatars[i];
            const btn = document.createElement("button");

            btn.type = "button";
            btn.className = "btn btn_sm btn_outline_secondary";
            btn.dataset.avatarId = avatar.id;
            btn.textContent = avatar.label;

            const isSelected = (avatar.id === this.selectedAvatar);
            btn.setAttribute("aria-pressed", String(isSelected));

            const self = this;
            btn.addEventListener("click", function () {
                self.uploadedAvatarDataUrl = null;
                self.selectedAvatar = avatar.id;
                self._syncAvatarSelectionUI();
            });

            this.avatarGridEl.appendChild(btn);
        }

        this._syncAvatarSelectionUI();
    }

    _syncAvatarSelectionUI() {
        if(this.avatarGridEl) {
            const buttons = this.avatarGridEl.querySelectorAll("[data_avatar_id]");

            for(let i = 0; i < buttons.length; i++) {
                const btn = buttons[i];
                const isSelected = (!this.uploadedAvatarDataUrl && btn.dataset.avatarId === this.selectedAvatar);

                btn.classList.toggle("active", isSelected);
                btn.setAttribute("aria-pressed", String(isSelected));
            }
        }

        if(this.avatarPreviewEl) {
            if (this.uploadedAvatarDataUrl) {
                this.avatarPreviewEl.src = this.uploadedAvatarDataUrl;
            } else {
                let foundAvatar = null;
                const avatars = AuthView.PRESET_AVATARS;

                for(let i = 0; i < avatars.length; i++) {
                    if(avatars[i].id === this.selectedAvatar) {
                        foundAvatar = avatars[i];
                        break;
                    }
                }

                if(foundAvatar) {
                    this.avatarPreviewEl.src = foundAvatar.src;
                } else {
                    this.avatarPreviewEl.src = AuthView.PRESET_AVATARS[0].src;
                }
            }
        }
    }

    async fileToCompactAvatar(file, size = 128) {
        if(!file || !file.type.startsWith("image/")) {
            throw new Error("Please select a valid image file.");
        }

        const bitmap = await createImageBitmap(file);
        const canvas = document.createElement("canvas");

        canvas.width = size;
        canvas.height = size;

        const ctx = canvas.getContext("2d");

        const side = Math.min(bitmap.width, bitmap.height);
        const sx = (bitmap.width - side) / 2;
        const sy = (bitmap.height - side) / 2;

        ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, size, size);
        bitmap.close();

        return canvas.toDataURL("image/jpeg", 0.82);
    }

    renderQuickProfiles() {
        if(!this.quickListEl) {
            return;
        }

        const profiles = this.auth.getProfiles();

        this.quickListEl.innerHTML = "";

        for(let i = 0; i < profiles.length; i++) {
            const profile = profiles[i];
            const btn = document.createElement("button");

            btn.type = "button";
            btn.className = "list_group_item list_group_item_action d_flex justify_content_between align_items_center";

            if(profile.displayName) {
                btn.textContent = profile.displayName;

            } else {
                btn.textContent = profile.name;
            }

            const badge = document.createElement("span");
            
            badge.className = "badge text_bg_secondary";

            let eloValue = 1200;

            if (profile.elo !== undefined && profile.elo !== null) {
                eloValue = profile.elo;
            }

            badge.textContent = "Point: " + eloValue;
            btn.appendChild(badge);

            const self = this;
            btn.addEventListener("click", function () {
                if(self.loginNameInput) {
                    self.loginNameInput.value = profile.name;

                    if(self.loginPinInput) {
                        self.loginPinInput.focus();
                    }
                }
            });

            this.quickListEl.appendChild(btn);
        }
    }

    renderSession(user) {
        if(this.sessionBoxEl) {
            if(user) {
                let playerName = user.name;

                if(user.displayName) {
                    playerName = user.displayName;
                }

                this.sessionBoxEl.textContent = playerName + " * Points: " + user.elo;
            } else {

                this.sessionBoxEl.textContent = "No active session";
            }
        }

        if(this.logoutBtn) {
            this.logoutBtn.disabled = !user;
        }
    }

    showFeedback(message, isError = false) {
        if(!this.feedbackEl) {
            return;
        }

        this.feedbackEl.textContent = message;

        if(isError) {
            this.feedbackEl.className = "alert alert_danger mt_3";

        } else {
            this.feedbackEl.className = "alert alert_success mt_3";
        }
    }

    _bindEvents() {
        if (this._bound) {
            return;
        }

        this._bound = true;

        let self = this;

        this.auth.addEventListener("auth:ready", function(event){
            self.renderQuickProfiles();
            self.renderSession(event.detail);
        });

        this.auth.addEventListener("auth:login", function(event) {
            self.renderQuickProfiles();
            self.renderSession(event.detail);

            let playerName = event.detail.name;
            if(event.detail.displayName) {
                playerName = event.detail.displayName;

            }
            self.showFeedback("signed in as " + playerName + ".");
        });

        this.auth.addEventListener("auth:logout", function() {
            self.renderQuickProfiles();
            self.renderSession(null);
            self.showFeedback("Signed out.");
        });

        if(this.logoutBtn) {
            this.logoutBtn.addEventListener("click", function() {
                self.auth.logout();
            });
        }

        if(this.avatarFileInput) {
            this.avatarFileInput.addEventListener("change", async function(event) {
                let file = null;
                if(event.target.files && event.target.files.length > 0) {
                    file = event.target.files[0];
                }

                if(!file) {
                    return;
                } 

                try {
                    self.uploadedAvatarDataUrl = await self.fileToCompactAvatar(file);
                    self._syncAvatarSelectionUI();
                    self.showFeedback("Custom avatar ready.");
                } catch (err) {
                    this.showFeedback(err.message, true);
                }
            });
        }

        if(this.loginForm) {
            this.loginForm.addEventListener("submit", async function(event) {
                event.preventDefault();

                try {
                    let nameValue = "";
                    if(self.loginNameInput) {
                        nameValue = self.loginNameInput.value;
                    }

                    let pinValue = "";
                    if(self.loginPinInput) {
                        pinValue = self.loginPinInput.value;
                    }

                    let rememberValue = true;
                    if(self.loginRememberInput) {
                        rememberValue = self.loginRememberInput.checked;
                    }

                    await self.auth.login({
                        name: nameValue,
                        pin:pinValue,
                        rememberMe: rememberValue
                    });

                    self.loginForm.reset();
                } catch (err) {
                    self.showFeedback(err.message, true);
                }
            });
        } 

        if(self.registerForm) {
            self.registerForm.addEventListener("submit", async function (event) {
                event.preventDefault();

                try {
                    let chosenAvatar = self.selectedAvatar;
                    
                    if(self.uploadedAvatarDataUrl) {
                        chosenAvatar = self.uploadedAvatarDataUrl;
                    }
                    let nameValue = "";
                    
                    if(self.registerNameInput) {
                        nameValue = self.registerNameInput.value;
                    }

                    let displayValue = "";

                    if(self.registerDisplayInput) {
                        displayValue = self.registerDisplayInput.value;
                    }

                    let pinValue = "";

                    if(self.registerPinInput) {
                        pinValue = self.registerPinInput.value;
                    }

                    let rememberValue = true;

                    if(self.registerRememberInput) {
                        rememberValue = self.registerRememberInput.checked;
                    }

                    await self.auth.register ({
                        name: nameValue,
                        displayName: displayValue,
                        avatar: chosenAvatar,
                        pin: pinValue, 
                        rememberMe: rememberValue
                    });

                    self.registerForm.reset();
                    self.uploadedAvatarDataUrl = null;
                    self.selectedAvatar = AuthView.PRESET_AVATARS[0].id;
                    self._syncAvatarSelectionUI();
                } catch (err) {
                    self.showFeedback(err.message, true);
                }
            });
        }
    }
}
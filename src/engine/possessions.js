export const weaponIsHeld = (weapon) => Boolean(weapon?.held && !weapon?.dropped);

export const weaponIsUsable = (weapon) => weaponIsHeld(weapon) && !weapon?.useless;

export const shieldIsHeld = (shield) => Boolean(shield?.present && !shield?.dropped);

export const holdsWeapon = (gladiator) =>
  weaponIsUsable(gladiator?.weapon) || weaponIsUsable(gladiator?.spareWeapon);

export const holdsShield = (gladiator) =>
  shieldIsHeld(gladiator?.shield) || shieldIsHeld(gladiator?.spareShield);

export const heldWeaponItem = (gladiator) => {
  if (weaponIsHeld(gladiator?.weapon)) {
    return gladiator.weapon;
  }
  if (weaponIsHeld(gladiator?.spareWeapon)) {
    return gladiator.spareWeapon;
  }
  return null;
};

export const weaponInUse = (gladiator) => {
  if (weaponIsUsable(gladiator?.weapon)) {
    return gladiator.weapon;
  }
  if (weaponIsUsable(gladiator?.spareWeapon)) {
    return gladiator.spareWeapon;
  }
  return heldWeaponItem(gladiator);
};

export const heldShieldItem = (gladiator) => {
  if (shieldIsHeld(gladiator?.shield)) {
    return gladiator.shield;
  }
  if (shieldIsHeld(gladiator?.spareShield)) {
    return gladiator.spareShield;
  }
  return null;
};

export const consumeHeldWeapon = (gladiator) => {
  if (weaponIsHeld(gladiator?.weapon)) {
    const consumed = {...gladiator.weapon};
    gladiator.weapon = {...gladiator.weapon, held: false, dropped: true, recoveredThisPhase: false};
    if (weaponIsHeld(gladiator.spareWeapon)) {
      gladiator.weapon = {...gladiator.spareWeapon, held: true, dropped: false};
      gladiator.spareWeapon = null;
    }
    return consumed;
  }
  if (weaponIsHeld(gladiator?.spareWeapon)) {
    const consumed = {...gladiator.spareWeapon};
    gladiator.spareWeapon = {...gladiator.spareWeapon, held: false, dropped: true, recoveredThisPhase: false};
    return consumed;
  }
  return null;
};

export const consumeHeldShield = (gladiator) => {
  if (shieldIsHeld(gladiator?.shield)) {
    const consumed = {...gladiator.shield};
    gladiator.shield = {...gladiator.shield, present: false, dropped: true};
    if (shieldIsHeld(gladiator.spareShield)) {
      gladiator.shield = {...gladiator.spareShield, present: true, dropped: false};
      gladiator.spareShield = null;
    }
    return consumed;
  }
  if (shieldIsHeld(gladiator?.spareShield)) {
    const consumed = {...gladiator.spareShield};
    gladiator.spareShield = {...gladiator.spareShield, present: false, dropped: true};
    return consumed;
  }
  return null;
};

export const weaponRecoveredThisPhase = (gladiator) =>
  Boolean(weaponInUse(gladiator)?.recoveredThisPhase);

export const clearGladiatorRecoveredWeaponFlags = (gladiator) => {
  if (gladiator?.weapon?.recoveredThisPhase) {
    gladiator.weapon = {...gladiator.weapon, recoveredThisPhase: false};
  }
  if (gladiator?.spareWeapon?.recoveredThisPhase) {
    gladiator.spareWeapon = {...gladiator.spareWeapon, recoveredThisPhase: false};
  }
};

# Shared closet images

`garments.png` is an AI-generated three-panel product photo: blue shirt, black coat and khaki trousers. Used only as clearly labelled sample illustrations in SharedClosetScreen.html, never as a replacement for an uploaded personal photo. CSS clips the three equal panels without altering the source image.

Firebase collections used by the screen:
- users/{userId}: userId, userName, groupCode
- groups/{groupCode}: groupCode, members
- clothes/{autoId}: ownerId, name, category, size, photoUrl, imageKey, isLendable, minTemp, maxTemp, wearCount, lastWornDate, createdAt
- borrowRequests/{autoId}: clothingId, clothingName, borrowerId, lenderId, names, dates, message, status

This classroom prototype uses local browser user IDs; it is not password authentication. No Firestore security rules were changed by this UI update.

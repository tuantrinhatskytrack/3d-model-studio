# Frosted Ref — Chênh lệch hình ảnh và kế hoạch hiệu chỉnh

**28/12/2026 · astra-gap-plan-v1 · Phạm vi điều tra và lập kế hoạch**

Mục tiêu của Leader và nhóm dựng hình là tái hiện ảnh toàn khung ở góc nhìn chính, đồng thời giữ mô hình đọc được khi xoay trong PBR Studio. Dùng bản JPEG 1248 × 832 làm chuẩn màu, bóng và bố cục. Nửa phải ảnh ghép đã mất phần lớn nền và bóng nên chỉ dùng để so hình và phân bố màu. Các thông số đề xuất dưới đây là điểm bắt đầu cho thử nghiệm A/B. Chưa sửa model hay render lại.

## 1. Tóm tắt chênh lệch cốt lõi

**Ba việc có thể kiểm chứng trước khi chỉnh ánh sáng** là khớp camera, đảo hướng mặt máng và phân lại vật liệu drone theo từng cụm hình học. Phép chiếu trực giao thử trên GLB hiện có đưa mép trái, trên, phải, dưới về xấp xỉ (204, 45, 1069, 782) so với (198, 47, 1077, 779) của ảnh đích. Trong GLB, cả 336 tam giác mặt trên của chín dải máng đều có pháp tuyến hướng xuống. Bốn vòng bảo vệ cánh lại nằm chung `body_2` với nắp máy và khớp chân. Cả hai bộ dựng hình đều nhận những sai khác này.

**Chênh do cách dựng hình.** WebGL có lưới, nền CSS sáng, bóng hướng khá cứng và ít bóng sát chân. Cycles cho bóng mềm, chiều sâu dưới đế, phản xạ trên cạnh và cảm giác kính rõ hơn. Tuy nhiên ánh sáng phản chiếu mạnh làm một số dải chuyển gần trắng. PBR Studio dùng ACES, PMREM và đèn trực tiếp. Cycles dùng AgX, sàn vật lý và bốn softbox, còn thay thông số vật liệu sau import. Hai ảnh hiện có khác cả camera và cách phơi sáng, chưa phải phép thử chỉ thay renderer.

**Chênh còn trong Cycles.** Màn hình và đế 01 nhỏ so với 03, trống nhiều ở trên. Vành drone, hộp trên và đầu càng còn đen. Đế lộ lưới đều thay vì các cụm linh kiện mờ dưới kính khói. Máng thiếu hai đường sáng sát mép. Mặt H, núm xoay và beacon thiếu tương phản. Cột giữa drone dày hơn ảnh đích. Tăng số mẫu chỉ giúp xử lý nhiễu ở mép kính, không tạo ra các chi tiết này.

### Mốc đối chiếu đã xem trực tiếp

| Đầu vào | Quan sát và cách dùng |
|---|---|
| `uploaded_media_1798445991435.jpg` · 2000 × 707 | Bên trái là WebGL, bên phải là bản đối chiếu nền trắng. Không suy ra FOV hoặc mức sáng từ bản ghép. |
| `skytrack_pipeline_photoreal_v2_1798438955032.jpg` · 1248 × 832 | Vật thể chiếm khoảng 70% chiều rộng và 88% chiều cao, bỏ qua bóng. Tỷ lệ chiều rộng biểu kiến đế 01/03 khoảng 423/490 = 0,86. |
| `cycles-ref-test2/frame_000.png` · 1280 × 854 | Biên xấp xỉ (245, 158) đến (967, 796), chiếm 56% × 75%. Đế 01/03 khoảng 300/472 = 0,64. `cfg.json` ghi 64 spp, perspective 30°, `position` [1.21, 0.86, 1.02], `target` [0.16, 0.075, −0.14], exposure +0.35. `manifest.json` ghi Blender 5.2.2 LTS, Metal M4, 10 731 ms. |
| `studio-03-cycles-live.png` · 1440 × 820 | Bảng Cycles hiện Standard, Still, Metal M4, 24.4 s, Persp, Iso 42°/29°, Explode 0%. Cụm vật thể nhỏ trong vùng ảnh, cùng vấn đề vành, máng và H. Chỉ so vùng PNG, loại thanh công cụ và cột Finishes. Hai thời gian trên không dùng để so hiệu năng. |

Đường dẫn dưới đây tính từ `designs/prototypes/3d-object-studio/`. Ký hiệu dòng **O** là `src/objects/skytrack-pipeline-frosted-ref.ts`, **C** là `scripts/render-cycles.py`, **V** là `src/core/StudioViewer.tsx`, **M** là `src/core/materials.ts`. Kích thước mô tả theo mm, đổi sang m trong mã. Màu hex theo sRGB. Các số đo biên ảnh ước lượng bằng mắt, các số đo mesh tính từ đỉnh sau biến đổi.

## 2. Đối chiếu theo khu vực

| Khu vực | Ảnh đích | WebGL · trái ảnh ghép | Cycles · PNG độc lập và ảnh Studio | Căn cứ trong mã |
|---|---|---|---|---|
| Mini-Pro | Cánh và vành trắng sữa, tay đòn mảnh tối, motor bạc, hộp trên sáng, chân có đầu trắng, cụm trước có điểm tối nhỏ | Cánh sáng nhưng vành đen dày, thân trên và chân gần như liền khối đen | Kính cánh rõ hơn, vành và chân vẫn tối. Drone cao hơn vị trí mong muốn khi khớp khung | O1204–1253, 1690–1714. Xem bảng mesh bên dưới. |
| Desktop Platform 01 | Nắp khói xám mỏng, cụm chip và tản nhiệt thấp thoáng. Thành đế kín, hai dãy khe xiên sâu bên hông, cổng ngang mặt trước | Mảng nắp trắng, cụm lá tản nhiệt nổi riêng lẻ, cảm giác hai tầng hở | Thấy lưới đều và đáy tối, thiếu cụm linh kiện phân bố quanh chân màn hình. Hông khá trơn | O344–392, 630–726, 749–827. Có 9 lá, 1 CPU, 4 IC, 2 thanh bus. Các khe là hộp gắn ngoài, 6 mỗi mặt Z và 5 mỗi mặt X. |
| Keyboard & Mouse | Khay mỏng ánh kim, phím than tách hàng, chuột trắng mờ có bánh xe tím | Phím xanh xám nhạt, hai phím tím hút mắt, chuột lẫn mặt bàn | Bóng dưới khay tốt hơn, khay đen dày, chuột vẫn khó tách khỏi nắp | O845–908. Khay 118 × 44 × 9, 60 phím nhỏ và 1 phím cách, chuột 32 × 52 × 11. |
| Monitor, rotary dial và UI | Viền bạc mảnh, cổ có lõi tối, chân trong có vạch tím. Núm tím đậm, nền UI đen, đường bay tím và cyan tách nhau | UI đã đúng bố cục, núm hồng sáng, thiếu vạch ở chân | Màn hình nhỏ, nền xám và sắc tím chuyển xanh nhạt. Chân ít tương phản | O448–542, 606–623, 916–998. Màn 244 × 148 × 19, núm Ø32 dùng `accent-violet`. Texture cấp cả `map` và `emissiveMap`. |
| Mobile Relay Hub 02 | Thân điện thoại tối, mép bạc, đế kính bậc, vòng vuông cyan mảnh, hai thẻ HUD viền tối, hai cung sóng sát đỉnh | Viền thân sáng trong, chân thẻ tím hồng, thẻ trái nhìn nghiêng, sóng cách xa máy | Hai thẻ và hai cung đều có. Thân, đế và khung thẻ hòa vào nhau, vòng cyan dày | O1006–1129, 1558–1561. `phBody`, `step1`, `step2` và khung HUD dùng chung `bezel-frosted-glass`. |
| Drone Launch Pad 03 | Mặt sứ xám sáng, H rỗng có nét đậm, cung ngoài tím, cung trong cyan, chấm hướng và khối tím có cạnh tối | H và vạch mờ, beacon hồng, trụ xanh đặc che tâm | H còn nhạt, cạnh nắp có hạt, trụ và bóng phản xạ dễ lấn radar | O395–445, 803–827, 1588–1598, 1730–1759. Decal 1024², 72 vạch nhỏ, 12 vạch lớn, 4 khối góc. |
| Hai nhánh đi và vòng hồi | Lòng nhôm đen bóng, hai đường sáng liên tục ở mép, rãnh phản chiếu. Chevron tím đi từ 01 tới 02 tới 03, cyan quay về 01 | Mặt máng bạc nhạt, một sọc ở giữa, đầu mũi tên ít khối | Bóng trụ và cạnh bên tốt hơn, mặt vẫn phản trắng. Mép sáng không liên tục qua co | O182–245, 1136–1196, 1610–1678. Đế rộng 44, track 30, chỉ một `glowCore` 5,5 ở tim. Đã có 2 + 2 + 3 chevron đùn khối. |
| Ánh sáng, bóng tiếp xúc, AO, nền | Nền xám lạnh sáng phía trên trái, bóng mềm kéo phải và xuống, đường tối mảnh sát chân | Lưới hiện rõ, bóng chéo sắc sau màn, thiếu vùng tối dưới ray | Có bóng tiếp xúc nhưng nền tối đều phía trên, sáng phía dưới. Vệt sáng trên kính và máng lấn màu | V231–288, 681–702, 868–919. M694–700 chỉ gán AO của texture hạt. C207–267, 306–353 có sàn và bốn đèn. |
| Camera và khung | Ba cụm cân đối, cạnh gần song song, đế 03 chỉ lớn hơn 01 vừa phải | Bố cục chữ S đúng, góc ảnh ghép gần đích hơn PNG độc lập | Cả hai ảnh Cycles đều thừa khoảng trên. Phối cảnh làm 01 lùi sâu và 03 lớn | O1260–1264, V143–208, 225, C491–518. Preset Iso chỉ đặt góc. Phép chiếu do camera đang dùng quyết định. |

### Mini-Pro — tên chính xác và quyết định gán slot

Đọc `public/imports/mini-pro-v6.glb` bằng `GLTFLoader` và `MeshoptDecoder`, cùng trình nạp với `src/core/glb-import.ts`. Có 56 định nghĩa mesh glTF, **68 đối tượng Mesh sau nạp** gồm `body_0` đến `body_51` và 16 phần rotor. Dùng tên sau nạp, trước khi Blender thêm hậu tố. Đối chiếu cột hiện tại với JSON của `public/skytrack-pipeline-frosted-ref.glb`. Hai SHA-256 rút gọn lần lượt là `7bfbab436528` và `ae443bba70a8`. Chưa xác minh GLB xuất sẵn trùng từng byte với đầu vào của hai ảnh Cycles.

Để tách cụm, đưa đỉnh về hệ của drone trước yaw, trừ tâm AABB và nhân cùng tỉ lệ span 206 mm như O1693–1711. Kích thước thu được 206 × 107,2 × 206. Ghép đỉnh trùng tọa độ ở độ chính xác 0,001 mm **chỉ để lập đồ thị liên thông**, sau đó đo từng cụm tam giác. Tên, vị trí, số cụm và slot hiện tại là dữ liệu kiểm tra. Vai trò GPS, cảm biến và gimbal là suy luận theo vị trí, cần soi cô lập trước khi chốt. Node không giải mã được một texture nhúng khi khảo sát. Kết quả không dùng màu pixel của texture đó.

| Bộ phận và `mesh.name` | Bằng chứng hình học | Slot hiện tại | Slot đề xuất và phạm vi |
|---|---|---|---|
| Vành bảo vệ trong `body_2` | 18 cụm. Bốn cụm ngoài có tâm (x,z) lần lượt (67,6,−64,7), (−64,7,−67,6), (−67,6,64,7), (64,7,67,6), y ≈ 20,5. Mỗi cụm cao 25,2 và rộng 70,7 × 76,5 hoặc đảo trục | `drone-graphite` sai ở cả bốn vành | Tách đúng 4 cụm sang `drone-prop-frosted`. Không đổi toàn bộ `body_2`. |
| Nắp `body_2`, chi tiết trên `body_0`, `body_4`, `body_5`, `body_35`, `body_51`, phần cao `body_19` và `body_42` | Nắp tâm (−0,1, 37,6, −0,4), kích thước 44,1 × 14,4 × 32,9. Hai mesh `body_0` và `body_51` có vật liệu nguồn mang tiền tố `UWB_Board`. Cụm cao `body_19` ở y ≈ 52,0, `body_42` ở 47,5 | Nắp và `body_19` thành `drone-graphite`, các mesh còn lại trong hàng này trắng | `drone-shell-white` cho nắp và vỏ cao. Giữ các phần trắng đang đúng. Giữ hoa văn nhỏ ở bo trên, không gọi toàn bộ bo UWB là GPS. |
| `prop1_mesh`, `prop2_mesh`, `prop3_mesh`, `prop4_mesh` | Cánh rộng 68,6–79,1 theo X/Z, dày khoảng 4,1, tâm y ≈ 26,5 | `drone-prop-frosted` đúng | Giữ, tách độ mờ qua slot riêng nếu vành biến mất trên nền sáng. |
| `prop1_mesh_1`, `prop2_mesh_1`, `prop3_mesh_1`, `prop4_mesh_1` | Chụp motor Ø14,2, y ≈ 23,2 | `drone-graphite` quá tối ở chụp | `internal-metal-silver` cho chụp, giữ chân tối. |
| `prop1_mesh_2`, `prop2_mesh_2`, `prop3_mesh_2`, `prop4_mesh_2` | Cụm trụ Ø14,3, cao 8,4, y ≈ 18,1 | `internal-metal-silver` hợp lý | Giữ bạc. Giữ tương phản ở đế, kiểm tra bốn motor đối xứng. |
| `prop1_mesh_3`, `prop2_mesh_3`, `prop3_mesh_3`, `prop4_mesh_3` | Vòng mỏng Ø12,3 × 0,6 tại y ≈ 21,8 | `drone-prop-frosted` do lọt điều kiện đầu | `drone-graphite` cho gioăng. Không tính là cánh. |
| Tay đòn, khung, càng `body_1`, chi tiết motor `body_43`, `body_44`, `body_45`, `body_46`, `body_48` | `body_1` có 11 cụm gồm bản chữ X 120,5 × 3,5 × 120,5 và hai thanh trượt dài 96,7 tại y ≈ −49,4. Các mesh 43–46 có chi tiết quanh tâm motor x,z ≈ ±54,7 | `body_1` graphite đúng. 43 và 45 graphite, 44, 46, 48 trắng do bắt tiền tố | Giữ `drone-graphite` cho tay, thanh và phần tối 43, 45. Dùng `internal-metal-silver` cho chi tiết motor sáng 44, 46, 48 sau khi kiểm tra cận. |
| Đầu càng `body_14` và khớp dưới `body_2` | Bốn đầu 12,3 × 8,4 × 8,4 ở y ≈ −49,4 và bốn khớp ở y ≈ −44,2 | Đều `drone-graphite` | `drone-shell-white` cho 4 đầu và 4 khớp. Giữ đoạn giữa hai đầu tối. |
| Mặt trước, camera và giá đỡ `body_42`, `body_19`, `body_2`, `body_3`, `body_47`, `body_18` | Tia từ +X tại y = 5,4 và z = ±11,6 chạm `body_42` đầu tiên tại x ≈ 60,2, sau đó `body_16`. `body_19` tạo mặt sau cặp này. Ở y = −14,3, z = 0 tia chạm `body_47`, hai bên chạm `body_3`. `body_18` ở giữa thân, x tối đa ≈ 11,2 | `body_42` và `body_47` trắng toàn bộ. `body_18` duy nhất dùng `drone-lens-dark`. `body_2`, `body_3` và `body_19` graphite | Thử `drone-lens-dark` cho đúng hai mặt tròn trước của `body_42`, bạc cho cụm mặt `body_19`, trắng cho vỏ `body_2` tâm x ≈ 36,3. Soi riêng giá dưới `body_3` và `body_47`, thử graphite cho lõi và trắng cho vỏ. Giữ phần tối `body_18` cho tới khi thấy rõ. Chưa đủ bằng chứng gọi riêng mesh nào là toàn bộ gimbal. |
| Điểm tím `body_6`, `body_8` và `body_27` | Hai mesh đầu có chi tiết cao khoảng 35–49. `body_27` là khối giữa ở y ≈ 23,1 | `drone-gimbal-violet` chỉ tới 6 và 8. 27 bị `body_2` bắt trước | Giữ tím có chọn lọc ở viền trên 6 và 8. Giữ 27 graphite nếu ảnh cô lập xác nhận nằm trong thân. |

**Lỗi phân loại có thể tái hiện.** O1219–1249 dùng `includes('body_1')` bắt cả `body_14` và `body_19`, `includes('body_2')` bắt `body_27`. `includes('body_4')` còn bắt `body_40` đến `body_49` trừ các tên đã khớp trước. Đổi sang so sánh bằng tuyệt đối xử lý lỗi tiền tố. Tách cụm mới xử lý được một mesh mang nhiều vai trò.

## 3. Kế hoạch thực thi theo pha

**Quy ước nghiệm thu.** Mỗi pha có ảnh WebGL và Cycles cùng pose, kèm PNG trước/sau tại 100%. Leader quyết định hình, ánh sáng, vật liệu, đọc ảnh và ghi PASS hoặc FAIL. Worker chỉ làm phần phi thị giác được đánh dấu W, có thể chạy song song khi khác file. Một người giữ quyền ghi O tại mỗi thời điểm. Chỉ mở pha phụ thuộc khi pha trước COMPLETE. Không đổi `part.id`, `materialSlot.id` hiện hữu, không ghi đè `public/imports/mini-pro-v6.glb`. Các thay đổi dùng chung trong `src/core/` là đề xuất riêng cần Leader duyệt phạm vi. Có thể hoàn tất đối chiếu bằng camera chỉnh tay, O và C trước khi chạm viewer.

### Pha A · Chuẩn hóa khung và dữ liệu

**WI-01 · W · Đối chiếu đầu vào không sửa model.** Đọc `src/core/glb-import.ts`, O1690–1714 và hai GLB. Trong lần triển khai, thêm kiểm tra riêng ở `scripts/check-frosted-ref.ts` (file mới đề xuất). Ghi số mesh, tên thiếu/thừa, phân bố slot, số tam giác, bounding box từng cụm, pháp tuyến từng đoạn và số điểm nối. Dùng dữ liệu trong bảng làm chuẩn cho asset nguồn. Nếu cấu trúc thay đổi, báo tên cụ thể và dừng tự phân loại. Không khóa số mesh đầu ra sau khi tách.

**WI-02 · W · Kiểm tra đường truyền cấu hình.** So `src/ui/CyclesPreviewPanel.tsx` dòng 193–208, `src/core/cycles-client.ts` dòng 63–78, 217–243, 297–305, `scripts/cycles-middleware.ts` dòng 125–147 và C540–548. Studio gửi `transparent`, `frameCount`, middleware đọc `transparentBg`, `turntableFrames`. Payload hiện thiếu `exposure`, middleware dùng 0.0, còn PNG độc lập dùng +0.35. Trong middleware, chuẩn hóa hai cặp tên với ưu tiên trường tường minh, giữ `false`, giới hạn 4–60 chỉ cho turntable. Dùng `safeId` để chọn cấu hình riêng cho `skytrack-pipeline-frosted-ref`, truyền tên cấu hình tường minh tới C. Dùng chung mức phơi sáng do Leader chọn ở WI-03. Kiểm tra payload tĩnh, nền trong, 8 khung và một object khác. Không cần sửa `vite.config.ts`. WI-01 và WI-02 độc lập.

**WI-03 · Leader · Khóa pose tham chiếu.** Dùng Ortho trong Studio với `explode = 0`, `droneYawDeg = -90`, `droneHoverMm = 82`, `showSignalRings = true`, `showHudChips = true`, không callout, không override. Chụp khung 3:2, cùng vùng nội dung ở 1248 × 832. Xác nhận các số sau trước khi đổi `defaultView` trong O1260–1264. Nếu muốn lưu preset, dùng V143–208 với cờ riêng cho object, áp dụng sau `syncOrthoFrustum` bằng `zoom = (top - bottom) / 0.770` và cập nhật projection. Đừng ghi đè góc người dùng sau mỗi lần đổi vật liệu.

```json
{
  "viewportWidth": 1248, "viewportHeight": 832, "samples": 64, "mode": "still",
  "center": [0.2025, 0.127, -0.160], "boundRadius": 0.538,
  "exposure": 0.0, "backdropColor": "#eef1f6", "transparentBg": false,
  "upgradeFrostedMaterials": true,
  "camera": {
    "position": [1.3189784, 1.0636192, 1.1713127],
    "target": [0.126, 0.094, -0.108],
    "projectionMode": "orthographic", "orthoScale": 0.770
  }
}
```

Đây là phép chiếu thử Three.js 43°/29° trên các đỉnh GLB hiện có, chưa qua shading. Bề rộng đế 01, 02, 03 dự đoán lần lượt 417, 392, 484 px. Tách tâm camera khỏi tâm rig đèn. C83–85 đổi trục một lần, C503–507 dùng `VERTICAL`. So với ảnh thật trước khi hiệu chỉnh thêm. Chụp thêm đối chứng Persp 42°/29°, FOV 36° tương ứng V225, dùng chính vị trí và target do client ghi lại. Không dùng kết quả 30° của PNG cũ làm bằng chứng trùng camera Studio.

**Nghiệm thu A · hai renderer.** Khung chính có bốn mép trong ±15 px quanh chuẩn, tỷ lệ rộng 01/03 từ 0,83 đến 0,89. Sai lệch cùng đỉnh 3 đế giữa WebGL và Cycles ≤ 3 px sau khi chuẩn hóa 1248 × 832. Soi cận chân màn và góc trước 03 ở 200% để kiểm tra đăng ký ảnh. Nếu lệch, kiểm tra aspect, zoom, target và projection trước khi đổi kích thước đế. Ghi lại camera, override, kích thước, exposure, spp và mã GLB cho mỗi cặp.

### Pha B · Sửa hai sai khác lớn về hình và phân vùng vật liệu

**WI-04 · Leader · Sửa hướng mặt rồi dựng máng hai viền.** Trong O182–245, với đường đi +Z, mặt trên đi theo +X rồi +Z nên tích có hướng ra −Y. Đảo thứ tự hai đỉnh của từng tam giác mặt dọc và hai nắp. Kiểm tra nắp đầu hướng ngược tangent, nắp cuối cùng chiều tangent. Giữ `FrontSide`, tính lại normals. Chụp A/B chỉ đổi winding. Trên GLB cũ, số mặt trên có `normal.y < -0.98` là 36 + 36 + 40 cho mỗi lớp đế, track và lõi. Lỗi này đã đo, phần phản trắng do đèn cần tách bằng ảnh A/B.

Sau khi sửa hướng, thay cấu trúc O1148–1180 bằng tiết diện sau, giữ đường tâm và đầu nối O1611–1678.

- Giữ đế 44 × 15, `conduit-gunmetal` màu `#202633`, metalness 0.82, roughness 0.26. Dùng lòng rộng 34, mặt trên cao 8,0 so với tim đường. `conduit-frosted-track` màu `#101521`, metalness 0.48, roughness 0.18, clearcoat 0.55, clearcoatRoughness 0.10, transmission 0.
- Dựng hai gờ nhôm rộng 5 ở ±19,5, cao tới 10,5. Chạy LED rộng 1,8–2,2 dọc ±17,8, cao tới 10,8. Chừa rãnh phản xạ tối 1,0 mỗi bên sát gờ. Dùng `right` và `localUp` của **cùng** tiết diện cho mọi offset. Tăng `cornerSubdivs` từ 10 lên 24–32, giữ khoảng cắt 68. Lấy UV dọc theo độ dài tích lũy. Không nhân đôi đường tim bằng dịch X/Z cố định.
- Hai nhánh đi giữ viền cyan và mũi tên tím, vòng hồi đổi vai. Tách slot LED mới `rail-led-cyan` màu `#69dafa` và `rail-led-violet` màu `#8865ef`, emissiveIntensity thử 0.55–0.80. Giữ `stream-violet` và `stream-cyan` cho chevron. Hạ emission mặt mũi tên về 0.25–0.40, thêm cạnh tối và vát 0,5. Kích thước danh nghĩa 24 × 26, nâng mặt trên 3,0–3,5 khỏi lòng, đáy tựa vào rãnh. O247–312 đặt tâm theo `trueUp` thay cho Y toàn cục, giữ đúng chiều tangent. Gắn `receiveShadow` cho lòng và `castShadow` cho gờ, chevron.

**WI-05 · Leader · Phân lại drone.** Thay O1204–1253 bằng bảng tên chính xác ở mục 2. Dùng `Map` hoặc regex neo `^prop([1-4])_mesh(?:_([123]))?$`. Các tên `body_*` chưa đổi giữ slot hiện tại bằng danh sách tường minh. Với `body_2`, `body_19`, `body_42` và các mesh hỗn hợp cần tách, phân loại nguyên cụm tam giác theo tâm và kích thước, dung sai ban đầu ±1 mm. Riêng vành cần cả `abs(x) > 60`, `abs(z) > 60`, y ≈ 20,5 và khớp kích thước. Xác nhận đủ bốn góc. Tái tạo index theo nhóm vật liệu hoặc submesh cùng transform, giữ UV, normal, hierarchy, tổng tam giác và pivot. Không cắt theo từng đỉnh. Cho Worker kiểm đếm qua WI-01, Leader kiểm ảnh cô lập từng màu trước khi chốt.

Trong O1400–1446 thử `drone-shell-white` màu `#e9edf3`, roughness 0.29, clearcoat 0.32, `drone-graphite` màu `#242934`, roughness 0.34. Với `drone-prop-frosted` thử `#edf1f6`, transmission 0.42, roughness 0.31, thickness 0.0015, IOR 1.46, opacity 1. Nếu vòng quá trong, thêm `drone-guard-milk` riêng với transmission 0.26. Dùng `drone-lens-dark` màu `#101622`, roughness 0.08, clearcoat 0.8, chỉ thử transmission ≤ 0.10 trên lõi tối. Chặn quy tắc kính chung của C trước khi so. Ở pose A drone dự đoán nằm y ≈ 415–591, đích khoảng 443–616. Thử `droneHoverMm` 54–56 thay vì 82 cho ảnh chính, giữ toàn dải 45–140. Chỉ đổi mặc định sau khi đối chiếu.

**Nghiệm thu B · hai renderer.** Chụp pose A, Top, Front và góc 75°/15° cận co hồi, thêm cận drone 3× ở yaw −90° và 0°. Tất cả mặt trên dải thẳng có `normal.y > 0.98`, không mất mặt khi xoay. Đếm hai viền trên cả ba đường, đủ bảy chevron đúng hướng, không khe hở > 1 px ở co trong ảnh chính. Đọc được nền tối giữa viền. Có 4 vành trắng, 4 cụm cánh, 4 motor, 4 đầu càng sáng, 2 thanh trượt tối và 2 điểm trước riêng biệt. Tổng tam giác drone trước/sau bằng nhau, span vẫn 206 ± 0,1 mm. Không đánh dấu đạt phần gimbal nếu chưa có ảnh cận chính diện và từ dưới.

### Pha C · Tạo chiều sâu cho 01, 02, 03 và thiết bị

**WI-06 · Leader · Mở khoang, dựng nắp và khe hông.** O735–839 hiện dùng hộp đặc phủ cả khoang. Với 01, `chassisH` = 25,76 và `frostedH` = 20,24. PCB và lá cao nhất chạm khoảng y = 41,48. Thay bằng khung rỗng dùng `createSharpFrameGeometry`, thành 3–4, nắp 3,2 từ y = 42,8 tới 46. Giữ đáy y = 0 và khe hở trên fin ≥ 1. Đặt gờ ghép tối 0,6–0,9 ở mép dưới. Nắp 02 dày 3,0, 03 dày 2,5, giữ cao độ mặt 36 và 28. Hạn chế hai bề mặt đồng phẳng. Giữ 4 vít mỗi đế và kiểm tra đường vào ray.

- O1265–1309, `platform-frosted-shell` thử `#c7d0dc`, roughness 0.20, transmission 0.78, IOR 1.49, thickness 0.0032, clearcoat 0.42, clearcoatRoughness 0.11, opacity 1. Khung `chassis-gunmetal` thử `#434955`, metalness 0.74, roughness 0.30. Nắp 02/03 có thể dùng slot riêng khi cần độ dày khác. M631–652 và M692–731 đã truyền các hệ số. GLB cũ ghi cả `alphaMode: BLEND` và transmission 0.88 với alpha 0.58. Thử bỏ alpha blend trên kính đặc, giữ alpha của decal. Không sửa toàn cục M.
- Thay 5 hộp hông 01 bằng hai cụm 10 khe mỗi mặt X, bước 5,2, rộng 2,2, cao 13, nghiêng 15°, sâu 2,5, đáy `#10141c`. Dành vùng trống giữa rộng ≥ 48 cho đầu ray. Dùng dải thành có lỗ đùn và nền lùi, tránh CSG runtime. Giữ 4–6 cổng ngang mặt Z, rộng 13, cao 4,6. Đế 02/03 giữ cổng ngang thấp, không nhân dãy khe máy tính sang mọi mặt.

**WI-07 · Leader · Tăng mật độ có chọn lọc.** O630–726 giữ PCB 274 × 204 × 4 của 01. Đặt 14 lá tản nhiệt rộng 2,2, bước 5,5, cao 11, dài 62 ở trái sau. Giữ CPU 66 × 58, thêm 12 IC phụ thành 3 cụm 4 chiếc, mỗi chiếc 8–16 × 6–12, cao 2–5. Dùng 3 busbar nhôm 3–5 rộng, 1,2 cao và 32 đường mạch 0,5–0,9 rộng có góc 45° trên texture PCB. Phân cụm quanh chân màn và bên phải bàn phím, chừa khoảng âm, tránh bus đi xuyên chip. Dùng `#202938` cho PCB, `#101722` cho IC, `#8995a5` cho fin, `#637083` cho trace. Hạn chế phát sáng trong khoang. O344–392 hạ alpha đường lưới từ 100/255 xuống 20–32/255, giữ viền, vít và một mã 01 sát mép trước. W có thể kiểm tra khoảng cách và đếm linh kiện trong script riêng sau khi có layout.

**WI-08 · Leader · Bàn phím, chuột, màn hình.** O845–998 giảm khay cao 9 xuống 5,5, thêm đế bạc dày 1,0, hạ vị trí phím tương ứng. Giữ 5 hàng, kiểm lại phím cách. Chọn `keycap-light` màu `#303642`, roughness 0.38, `keycap-dark` màu `#131820`, bỏ phát sáng ở hai phím nhấn. Chuột giữ footprint, dùng vỏ riêng `#e2e6ee`, transmission 0.40, roughness 0.25, đường chia phím 0,45 và bánh xe tím Ø5,6. Giữ chiều cao màn trước khi thử thu rộng từ 244 còn 236 nếu ảnh khớp pose vẫn dư. Thêm viền bạc 1,2, lõi cổ tối rộng 18, vạch tím 38 × 2 trên chân. Thử núm Ø26 × 10, 32 rãnh nhỏ, `#583bb8`, roughness 0.23, clearcoat 0.38, không emission. O448–542, 606–623 giữ polygon, thước và biểu đồ, dùng nền `#0c1020`. Giảm hệ số phát sáng monitor/phone/HUD từ 1.25/1.3/1.2 xuống 0.95/1.05/0.90. Chỉ nâng texture màn lên 2048 × 1152 khi cận cảnh còn răng cưa, nhân đôi cả tọa độ và nét. Kiểm tra clone `emissive-screen-ui` sau khi đổi Finishes.

**WI-09 · Leader · Mobile Relay Hub.** O1006–1129 giữ góc nghiêng −0.14 rad, dùng thân tối `#191d2a`, roughness 0.28, transmission 0, mép bạc 1,2 và kính trước mỏng. Tách khỏi vật liệu plinth. Bậc 172 × 172 và 88 × 68 dùng `#d6dfeb`, transmission 0.82, roughness 0.16, opacity 1. Giảm bề rộng vòng cyan từ 5 còn 2,5 bằng cách đổi kích thước trong 146 thành 151, ngoài 156, cao 2. Tạo đế tối nhỏ đỡ thân. Giữ 2 HUD, giảm chân tím 24 xuống 16, thêm khung graphite 1,2. Thử góc thẻ trái +0.12 thay +0.28 rad để lộ đồ thị. Hạ tâm hai cung từ `phH * 0.5 + 0.02` xuống `phH * 0.5 - 0.008`, bán kính 26/39, nét 2,0. Kiểm tra khoảng hở thực sau góc nghiêng.

**WI-10 · Leader · Launch Pad.** O395–445, 803–827 tăng decal lên 2048² bằng hệ số tọa độ 2, giữ kích thước thật. Dùng nền `#e4e8ef`, H `#485368` rộng nét 1,2–1,5 mm, cung ngoài `#7651cf`, cung trong `#55bfe5`, ticks `#647085`. Giữ 72/12 vạch, thêm 4 chấm phương vị. Đưa `03` ra góc xa bên phải trong ảnh, giữ `PAD//H` thoáng. Giảm clearcoat decal xuống 0.12, roughness 0.40. O1588–1598 đặt 4 beacon ở ±122, kích thước 14 × 14 × 6, đáy tiếp xúc mặt đế, chân tím đậm và nắp `#7354d7` emission 0.12. O1730–1759 thử bỏ lõi đặc khỏi ảnh chính, giảm bán kính cột 8/14 còn 2/4, dùng slot riêng mờ nhẹ. Giữ hai vòng 48/34 nhưng thu nét xuống 2,0–2,5. Kiểm tra không làm mất part hoặc chức năng bật tắt vòng.

**Nghiệm thu C · hai renderer.** Chụp pose A với hover đã chọn, Top cận 01 và 03, Side 90°/10° nhìn hông 01, cận 02 từ 65°/20°, Front cận màn. Ở 100% nhìn qua kính phân biệt được vùng fin, CPU và ít nhất 2 cụm IC, lưới không nổi hơn linh kiện. Ở cận 3× đếm đủ 2 × 10 khe hông 01, 5 hàng phím, đường chia chuột và bánh xe. Màn và phone có nền tối, không mất các điểm đường bay, đủ 2 HUD, 2 sóng, 1 viền cyan liên tục. H không bị cột che kín, phân biệt hai màu cung, đủ 4 beacon ở Top. Soi mặt cắt bảo đảm không có fin xuyên nắp, thẻ che màn hoặc chân nổi khỏi đế.

### Pha D · Hiệu chỉnh Cycles và bản xem nhanh WebGL

**WI-11 · Leader · Quy tắc shader riêng trong C371–488.** Chạy ảnh kiểm soát với `upgradeFrostedMaterials` tắt rồi bật. Trong cấu hình Frosted Ref, dùng ID chính xác từ material extras nếu import còn giữ, nếu thiếu thì dùng tên bỏ hậu tố số của Blender như `.001`. Ghi log tên, nhánh, socket có liên kết và giá trị sau xử lý. Giữ nguyên node texture, alpha decal và ORM. C88–98 từ chối sửa socket đã nối, nên muốn đổi roughness có map cần sửa hệ số ở nguồn hoặc đặt node nhân trước socket. Đừng tính tăng bộ đếm `upgraded` là đã đổi shader thành công.

| Nhóm | Hành vi hiện tại | Thử trong cấu hình riêng |
|---|---|---|
| Kính, cánh, lens | C443–474 áp 0.88/0.14 cho transmission/roughness của mọi tên có `frosted` đi tới nhánh này. `drone-lens-dark` có thể lên transmission 0.95. | Ưu tiên bảng WI-05/06/09. Giữ kính khói, cánh tán xạ và mặt quang học thành ba nhóm. Không đẩy màu nắp về gần trắng. |
| Máng và decal | C383–389 áp coat 0.35 lên decal. C435–441 đã xử lý `conduit-frosted-track` trước nhánh kính. | Giữ track đặc, áp roughness và coat WI-04, decal WI-10. Kiểm tra phản xạ trước khi tăng emission. |
| UI, LED, chevron | C391–433 thử ghi 1.65 cho screen, 1.55 cho stream, 0.72 cho accent nếu socket tự do. | Giữ giá trị theo từng material từ GLB, chỉ bù sau ảnh A/B. Giới hạn bloom vào đèn và vòng, loại nền UI, chữ, núm và phím. |

**WI-12 · Leader · Bóng, nền và hậu kỳ trong C108–175, 207–353, 576–593.** Giữ AgX và cùng look cho mọi so sánh Cycles. Mức đầu 0 EV, so ±0.25 EV sau khi khóa rig. C306–353 hiện key gần trục camera, fill và hai rim khá mạnh. Thử key lệch trái khung ở offset Three `(-2.4*r, 3.4*r, 1.5*r)`, kích thước `2.4*r × 1.8*r`. Giữ `e_scale`, hệ số key/fill/rim trái/rim phải lần lượt 17/4.5/3/3.5 thay 16.5/7.8/6.5/7.2. Chuyển fill sang phải ở `(2.3*r, 1.8*r, 1.1*r)`. Hạ ambient world 0.82 xuống 0.45–0.55. Dịch key từng bước theo bóng thực, ưu tiên bóng xuống phải. Nếu máng vẫn phản trắng, dùng một tấm đen chỉ hiện trong phản xạ, tránh chắn đèn chính.

Sàn `Studio_Cyclorama_Floor` ở `min_pt.z` phủ khung, vì vậy chỉnh cả sàn thay vì chỉ đổi `backdropColor`. Thử sàn `#edf0f5`, roughness 0.68, Specular IOR Level 0.24. Chỉnh dải sáng trái trên bằng nguồn lớn hoặc gradient nhẹ trên sàn. Ưu tiên contact shadow thật. Nếu thiếu, thử nhân AO giới hạn 4–8 mm dưới chân đế với trọng số 0.08–0.12, tránh làm xám mặt kính. Dùng 64 spp cho A/B, 128–192 spp cho ảnh chốt, adaptive threshold 0.01 thay 0.02 khi còn hạt, giữ denoise và so crop mép kính với bản chưa khử nhiễu. Chỉ thử tăng max bounces 8 lên 12 khi có dấu hiệu các lớp kính thành đen.

C174 đang tắt compositing. Thêm tùy chọn riêng cho ảnh chốt. Bật `scene.render.use_compositing`, kiểm tra API node khả dụng trên Blender đang chạy. Lấy pass emission cô lập LED bằng mask, tạo `Glare` kiểu `FOG_GLOW` chỉ lấy phần quầng, cộng 5–10% vào Combined trong không gian tuyến tính trước AgX. Thử ngưỡng 0.6–1.0 theo pass, nếu pass tối thì tăng gain trên nhánh mask riêng. Giữ alpha gốc, không cộng lại nguồn sáng lần hai. Bỏ qua nếu không có socket tương thích và ghi rõ trong log. Nghiệm thu bản không glow trước rồi mới so bản có glow.

**WI-13 · Leader · WebGL tùy chọn, tách khỏi thay đổi model.** Nếu được duyệt mở rộng viewer, tạo preset PBR riêng cho `skytrack-pipeline-frosted-ref` trong V215–288, 681–702, 862–919. Giữ `RoomEnvironment` và PMREM blur 0.04 cho vòng đầu. Thử `environmentIntensity` 0.80, ACES exposure 1.00, ambient/hemi 0.25/0.35, key/fill 2.1/0.45. Hướng key theo WI-12, target đúng tâm đế. Giữ shadow map 2048², siết frustum từ ±2.2r về khoảng ±1.35r sau khi kiểm tra cắt bóng. Thử `normalBias` 0.0004 m và bóng nhận 0.34. Tắt grid ở preset ảnh, đổi nền CSS thành dải xám lạnh từ trái trên `#f1f5f8` tới phải dưới `#d9dbe1`. Bổ sung bóng tiếp xúc mờ từ depth pass nhìn từ trên, 512², chỉ cập nhật khi model hoặc pose đổi nếu bóng chân vẫn thiếu. Không áp AO toàn màn hình trước khi đo chi phí.

Áp preset khi mount, khi đổi object và khi trở lại PBR. V869–875 hiện ép lại exposure 1.2 và bật lưới. Khôi phục toàn bộ đèn, nền và cờ hiển thị khi rời preset. Giữ Outline, Blueprint, export sạch helper. Không cần đổi M để sửa opacity từng slot. Nếu chưa mở phạm vi core, dùng Ortho và zoom thủ công, chấp nhận lưới và ánh sáng hiện hữu trong ảnh WebGL, báo riêng phần chưa đạt.

**Nghiệm thu D · hai renderer.** So cùng pose A trên nền đặc. Đo trung bình RGB sRGB ở bốn ô 40 × 40 px không chạm vật thể, thứ tự trái trên, phải trên, trái dưới, phải dưới. Ảnh đích lần lượt (241,245,248), (222,224,229), (229,231,236), (217,219,225). PNG cũ có hai góc trên cùng (201,203,206), hai góc dưới (228,229,231) và (229,230,232). Mục tiêu sai số mỗi kênh ≤ 10 ở Cycles, ≤ 16 ở WebGL có preset. Chụp cận đế 01, chân trụ vòng hồi và cặp vòng 03. Bóng phải liền chân, mềm dần, không có khe sáng hoặc viền đen kép. Không mất hai dải LED trên đoạn phản sáng. Bản có glow chỉ loang khoảng 1–3 px ở 1248 × 832, H và chữ vẫn rõ. Chuyển PBR, Outline, Blueprint rồi trở về PBR và mở object khác để kiểm rò preset. So thời gian khung cùng thiết bị khi orbit trước/sau, bỏ contact pass nếu trung vị tăng quá 15%.

### Pha E · Chốt bằng chứng và kiểm hồi quy

**WI-14 · W · Kiểm tra kỹ thuật trong lần triển khai.** Từ thư mục studio, dùng đường dẫn đầu ra riêng còn trống. Khối JSON ở WI-03 là nội dung `cfg.json` cho lần dựng cơ sở. Khi thêm cấu hình riêng ở WI-02, đồng bộ các khóa mới cho cả CLI và Studio. Các lệnh dưới đây thuộc bước triển khai sau, chưa chạy trong lần lập kế hoạch.

```sh
npm run typecheck
npm run generate:glb -- --object skytrack-pipeline-frosted-ref --out "$OUT/skytrack-pipeline-frosted-ref.glb"
npm run verify:glb -- "$OUT/skytrack-pipeline-frosted-ref.glb" --object skytrack-pipeline-frosted-ref
blender -b --factory-startup -P scripts/render-cycles.py -- "$OUT/cfg.json" "$OUT/skytrack-pipeline-frosted-ref.glb" "$OUT/cycles"
```

Đặt `OUT` trỏ tới thư mục kiểm tra riêng trước khi chạy. Ghi lại minY, số tam giác, texture, slot, tham số và thời gian. Kiểm thêm `alphaMode`, `KHR_materials_transmission` và `KHR_materials_clearcoat` theo nhóm. Nếu kiểm tra kết nối cảnh báo, khoanh vùng từng cụm, phân biệt drone bay và HUD chủ ý với khe hở hình học. Không bỏ qua lỗi chỉ vì ảnh chính trông ổn.

**WI-15 · Leader · So ảnh và quyết định.** Chụp song song hai bộ ảnh ở pose A, pose A đã hạ drone, Persp đối chứng, Top, Front, Side. Cận 3× bằng đổi zoom hoặc `orthoScale` còn khoảng 0.257 và đưa target vào từng vùng, không phóng nội suy PNG. Chụp riêng 01, 02, 03, drone, co hồi. Thử hover 45/82/140, yaw −180/−90/0/180, bật tắt riêng từng toggle và explode 0/100%. Kiểm 10 part hiện tại, 4 HUD/screen texture gồm monitor, phone và 2 thẻ khi bật. Lưu cùng ma trận một ảnh Cycles gọi từ Studio và một ảnh CLI từ đúng GLB cùng cấu hình. Ghi rõ môi trường, góc, giá trị override và lý do cho từng sai khác còn giữ.

**Nghiệm thu E.** Chỉ chốt khi WI-14 có kết quả rõ, cả hai renderer có ảnh tương ứng từng mốc A–D, không sai hướng luồng, không mất mesh, không clipping ngoài chủ ý và không thay đổi object khác. Leader ghi riêng kết luận từng renderer và xin đánh giá độc lập trên ảnh trước/sau. Khi không có preset viewer hoặc chưa kiểm được camera trước của drone, nêu đúng phần đó trong kết quả.

## 4. Giới hạn thực tế

- **Cycles và model đã hiệu chỉnh, mục tiêu khoảng 95% ở một góc chính.** Có cơ sở để khớp khung, tỷ lệ ba đế, phân mảng trắng và than trên drone, nhịp hai viền, độ sâu hông máy, bóng tiếp xúc và độ đục kính. Phép chiếu thử chỉ chứng minh khả năng khớp khung. Chưa có ảnh mới để chấm độ giống. Ảnh AI không cung cấp hình học mặt khuất hoặc vật liệu đo thực.
- **WebGL thời gian thực, kỳ vọng khoảng 75–85% với preset riêng.** Có thể giữ cùng geometry, ký hiệu, màu chủ đạo và bố cục. Phản xạ từ môi trường dựng sẵn, truyền sáng qua nhiều lớp, che khuất và bóng mềm sát chân sẽ khác Cycles khi xoay. Đo hiệu năng trước khi thêm pass. Không dùng mức này làm điểm đã nghiệm thu.
- **Phần cần hậu kỳ hoặc texture tốt hơn.** Quầng LED cục bộ cần compositor nếu emission thuần chưa cho vùng sáng mềm. Xước kim loại theo hướng, vân phủ kính, chữ phím, mạch in và nhãn cận cảnh cần UV, normal/roughness map đúng tỉ lệ hoặc artwork độ phân giải cao. Glare không sửa được winding, sai slot, thiếu khe hay camera lệch. Gimbal và loại bo trên drone cần ảnh cô lập hoặc thông tin từ tác giả asset để xác nhận chức năng.

## 5. Thứ tự ưu tiên theo tác động

1. **Khóa Ortho 43°/29° và khung 3:2.** So tỷ lệ 01/03 trước khi sửa kích thước.
2. **Sửa winding và làm hai viền máng.** Chụp riêng lần đảo mặt để thấy chính xác tác động.
3. **Tách bốn vành khỏi `body_2`, làm sáng nắp và đầu càng.** Thử giảm hover ở cùng pose.
4. **Dựng lại khoang 01, hông máy và nắp khói.** Chỉnh thân 02, H, beacon và trụ 03 trong cùng lượt kiểm các đế.
5. **Chốt ánh sáng, vật liệu và bóng theo ảnh toàn khung.** Sau đó mới quyết định glow, texture cận và chi phí nâng cấp viewer.

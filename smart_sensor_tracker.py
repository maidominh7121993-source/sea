#!/usr/bin/env python3
# -*- coding: utf-8 -*-

"""
=============================================================================
             HỆ THỐNG CẢM BIẾN CAMERA TƯƠNG TÁC MÀN CHIẾU (UVC/VGA USB)
=============================================================================
Mô tả: 
  - Kịch bản Python xử lý hình ảnh thời gian thực 30+ FPS từ VGA USB Camera.
  - Sử dụng phương pháp hiệu chuẩn 4 góc (Perspective Homography) để khớp khớp 
    vùng bắt của camera với hình ảnh máy chiếu trên bàn hoặc sàn nhà.
  - Nhận diện chuyển động (vẫy tay, giẫm chân, vật thể di động) từ camera.
  - Lọc nhiễu thông minh, làm mượt tọa độ và tự động mô phỏng chuột ảo (Mouse Click) 
    ở cấp độ hệ điều hành Windows mà không cần thêm phần cứng phụ trợ.
    
Yêu cầu thư viện cài đặt:
  pip install opencv-python numpy

Phím tắt điều khiển:
  - [C] : Bật/Tắt chế độ hiệu chuẩn (Calibration Mode). 
          Trong chế độ hiệu chuẩn, nhấp và kéo thả 4 điểm mốc đỏ (Góc 1 -> 4) 
          để khớp chính xác viền máy chiếu hiển thị trên camera.
  - [S] : Lưu cấu hình hiệu chuẩn vào file 'calibration_config.json' (Không cần căn chỉnh lại lần sau!).
  - [R] : Làm mới ảnh nền môi trường (Reset Background Anchor).
  - [D] : Bật/Tắt chế độ xem thử mặt nạ nhị phân tách bóng chuyển động (Debug Mask).
  - [ESC] : Thoát chương trình.
"""

import cv2
import numpy as np
import json
import os
import time
import ctypes

# Khai báo cấu trúc mô phỏng chuột máy tính Windows (Không cần cài thư viện ngoài để giảm thiểu lỗi)
SendInput = ctypes.windll.user32.SendInput
# Cấu trúc C-Types cho Win32 API
class MOUSEINPUT(ctypes.Structure):
    _fields_ = [
        ("dx", ctypes.c_long),
        ("dy", ctypes.c_long),
        ("mouseData", ctypes.c_ulong),
        ("dwFlags", ctypes.c_ulong),
        ("time", ctypes.c_ulong),
        ("dwExtraInfo", ctypes.POINTER(ctypes.c_ulong))
    ]

class INPUT(ctypes.Structure):
    _fields_ = [
        ("type", ctypes.c_ulong),
        ("mi", MOUSEINPUT)
    ]

# Hằng số sự kiện chuột ảo Windows
MOUSEEVENTF_MOVE = 0x0001
MOUSEEVENTF_LEFTDOWN = 0x0002
MOUSEEVENTF_LEFTUP = 0x0004
MOUSEEVENTF_ABSOLUTE = 0x8000

# Trực quan hóa tọa độ tuyệt đối Windows (0 đến 65535)
def send_mouse_event(x_normalized, y_normalized, is_down=False, is_up=False, is_move=True):
    """
    Gửi sự kiện chuột ảo đến Windows bằng cấu trúc ctypes chính xác
    Tọa độ x, y đầu vào chuẩn hóa từ 0.0 đến 1.0 đại diện toàn dải màn hình máy tính
    """
    x_absolute = int(x_normalized * 65535)
    y_absolute = int(y_normalized * 65535)
    
    extra = ctypes.c_ulong(0)
    
    # 1. Di chuyển chuột tuyệt đối
    if is_move:
        inp_move = INPUT()
        inp_move.type = 0 # INPUT_MOUSE
        inp_move.mi = MOUSEINPUT(
            x_absolute, y_absolute, 0, 
            MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE, 
            0, ctypes.pointer(extra)
        )
        SendInput(1, ctypes.pointer(inp_move), ctypes.sizeof(inp_move))
        
    # 2. Nhấp chuột xuống
    if is_down:
        inp_down = INPUT()
        inp_down.type = 0
        inp_down.mi = MOUSEINPUT(
            x_absolute, y_absolute, 0, 
            MOUSEEVENTF_LEFTDOWN | MOUSEEVENTF_ABSOLUTE, 
            0, ctypes.pointer(extra)
        )
        SendInput(1, ctypes.pointer(inp_down), ctypes.sizeof(inp_down))
        
    # 3. Nhả chuột ra
    if is_up:
        inp_up = INPUT()
        inp_up.type = 0
        inp_up.mi = MOUSEINPUT(
            x_absolute, y_absolute, 0, 
            MOUSEEVENTF_LEFTUP | MOUSEEVENTF_ABSOLUTE, 
            0, ctypes.pointer(extra)
        )
        SendInput(1, ctypes.pointer(inp_up), ctypes.sizeof(inp_up))

class CameraProjectorTracker:
    def __init__(self):
        self.config_file = "calibration_config.json"
        
        # Kích thước dải phân giải xử lý hình ảnh
        self.cam_width = 640
        self.cam_height = 480
        
        # Mở Camera kết nối đầu tiên (UVC VGA USB camera thông dụng)
        self.cap = cv2.VideoCapture(0)
        self.cap.set(cv2.CAP_PROP_FRAME_WIDTH, self.cam_width)
        self.cap.set(cv2.CAP_PROP_FRAME_HEIGHT, self.cam_height)
        
        # Đọc ngược lại kích thước thực tế nhận diện được từ Driver camera
        real_w = self.cap.get(cv2.CAP_PROP_FRAME_WIDTH)
        real_h = self.cap.get(cv2.CAP_PROP_FRAME_HEIGHT)
        if real_w and real_h:
            self.cam_width = int(real_w)
            self.cam_height = int(real_h)
            
        print(f"[*] Đang sử dụng Camera độ phân giải tối ưu: {self.cam_width}x{self.cam_height}")
        
        # Trạng thái điều khiển chế độ
        self.calibration_mode = False
        self.debug_mode = False
        self.selected_point_index = -1
        
        # Tạo sẵn tọa độ 4 điểm góc mặc định (Để hiệu chuẩn bóp mép hình máy chiếu)
        # Điểm mốc: [Góc Trên-Trái, Góc Trên-Phải, Góc Dưới-Phải, Góc Dưới-Trái]
        self.points = [
            [50, 50],
            [self.cam_width - 50, 50],
            [self.cam_width - 50, self.cam_height - 50],
            [50, self.cam_height - 50]
        ]
        
        # Cố gắng nạp cấu hình đã lưu trước đó nếu có sẵn
        self.load_calibration()
        
        # Nền môi trường lưu giữ để thực hiện phép trừ trừ ảnh tĩnh (Background Subtraction)
        self.bg_accumulator = None
        self.bg_update_ratio = 0.02 # Cập nhật nền chậm dần để thích nghi với ánh sáng phòng thay đổi bóng mây
        
        # Sử dụng thuật ngữ làm mượt tọa độ tránh giật rung chuột (Exponential Moving Average Filter)
        self.smoothed_x = 0.5
        self.smoothed_y = 0.5
        self.smoothing_factor = 0.25 # Chỉ số lọc rung (Càng giảm càng mượt/trễ nhẹ, càng tăng càng nhạy/rung)
        
        # Ngưỡng nhạy nhận diện chuyển động
        self.motion_threshold = 28
        self.min_contour_area = 150 # Số pixel tối thiểu của bàn tay vẫy để loại trừ nhiễu bụi li ti
        
        # Quản lý click đúp và giữ chuột thông minh chống lag đột ngột
        self.last_active_time = 0
        self.is_mouse_holding = False
        self.hold_timeout = 0.25 # Số giây duy trì đè chuột khi tay di động liên tục

    def load_calibration(self):
        if os.path.exists(self.config_file):
            try:
                with open(self.config_file, 'r') as f:
                    saved_points = json.load(f)
                    if len(saved_points) == 4:
                        self.points = saved_points
                        print("[+] Đã nạp thành công bộ Hiệu Chuẩn 4 Góc cũ từ file cấu hình!")
            except Exception as e:
                print(f"[-] Lỗi nạp cấu hình: {e}. Sử dụng cấu hình mặc định.")

    def save_calibration(self):
        try:
            with open(self.config_file, 'w') as f:
                json.dump(self.points, f, indent=2)
            print(f"[+] Đã lưu cấu hình hiệu chỉnh mới rộng rãi vào {self.config_file}!")
        except Exception as e:
            print(f"[-] Không thể ghi file cấu hình: {e}")

    def get_warp_matrix(self):
        """
        Tạo ma trận bóp mép phối cảnh từ 4 điểm tùy chỉnh tới kích thước màn hình vuông tỷ lệ
        """
        src = np.float32(self.points)
        dst = np.float32([
            [0, 0],
            [self.cam_width, 0],
            [self.cam_width, self.cam_height],
            [0, self.cam_height]
        ])
        return cv2.getPerspectiveTransform(src, dst)

    def mouse_callback(self, event, x, y, flags, param):
        """
        Bộ bắt tương tác kéo thả 4 điểm hiệu chuẩn bằng chuột trên cửa sổ máy tính
        """
        if not self.calibration_mode:
            return
            
        if event == cv2.EVENT_LBUTTONDOWN:
            # Tìm điểm hiệu chuẩn gần chuột nhấp nhất để lôi kéo
            self.selected_point_index = -1
            best_dist = 22 # Bán kính chạm 22 pixel nhạy bén
            for i, p in enumerate(self.points):
                dist = np.hypot(x - p[0], y - p[1])
                if dist < best_dist:
                    best_dist = dist
                    self.selected_point_index = i
                    
        elif event == cv2.EVENT_MOUSEMOVE:
            # Đang kéo giữ điểm đó di chuyển
            if self.selected_point_index != -1:
                # Đảm bảo giữ trong ranh giới bức ảnh camera
                self.points[self.selected_point_index][0] = max(0, min(self.cam_width, x))
                self.points[self.selected_point_index][1] = max(0, min(self.cam_height, y))
                
        elif event == cv2.EVENT_LBUTTONUP:
            self.selected_point_index = -1

    def run(self):
        # Tạo cửa sổ cài đặt
        window_name = "CAM SENSOR TRACKING SYSTEM"
        cv2.namedWindow(window_name)
        cv2.setMouseCallback(window_name, self.mouse_callback)
        
        print("\n" + "="*60)
        print(" CHƯƠNG TRÌNH KẾT NỐI CAMERA USB VGA GIẢ LẬP TRỎ CHUỘT ẢO")
        print("="*60)
        print(" HƯỚNG DẪN BẮT ĐẦU:")
        print("  1. Hãy chiếu game lên mặt bàn hoặc sàn nhà bằng Máy Chiếu.")
        print("  2. Nhấn phím 'C' để bật giao diện cài đặt viền đỏ (Hiệu chuẩn).")
        print("  3. Sử dụng chuột, kéo 4 góc màu đỏ tương ứng chính xác vào")
        print("     vùng hình chữ nhật máy chiếu đang phát trên màn hình vật lý.")
        print("  4. Nhấn phím 'S' để lưu vĩnh viễn cấu hình này.")
        print("  5. Nhấn phím 'C' lần nữa để tắt hiệu chuẩn và bắt đầu nhún nhảy vẫy tay!")
        print("  * Nhấp phím 'R' nếu cảm biến bị bám vết hoặc thay đổi luồng sáng lớn.")
        print("="*60 + "\n")

        while True:
            ret, frame = self.cap.read()
            if not ret:
                print("[-] Lỗi mất kết nối Camera vật lý!")
                time.sleep(1)
                continue
                
            # Đảo gương ảnh để chiều chuyển động tự nhiên với người chơi trước màn chiếu
            frame = cv2.flip(frame, 1)
            
            # Xử lý hình ảnh nhị phân tìm vùng chuyển động
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            # Làm mịn Gauss để triệt tiêu nhiễu hạt muỗi từ camera rẻ tiền VGA
            gray_blurred = cv2.GaussianBlur(gray, (21, 21), 0)
            
            # Khởi tạo hoặc cập nhật trôi mốc lưu nền tĩnh
            if self.bg_accumulator is None:
                self.bg_accumulator = np.float32(gray_blurred)
                continue
                
            # Tự động cập nhật nền trôi để tối ưu độ lệch ánh sáng chậm của máy chiếu hay bóng mây phòng khách
            cv2.accumulateWeighted(gray_blurred, self.bg_accumulator, self.bg_update_ratio)
            background = cv2.convertScaleAbs(self.bg_accumulator)
            
            # Tính toán độ chênh chênh lệch tuyệt đối so với nền mốc
            difference = cv2.absdiff(gray_blurred, background)
            
            # Phân tách nhị phân (Thresholding) các điểm chuyển động khác biệt
            _, thresh = cv2.threshold(difference, self.motion_threshold, 255, cv2.THRESH_BINARY)
            
            # Giãn nở và bồi đắp nhị phân để kết hợp các vết lốm đốm thành một bàn tay hay bước bàn chân vững chắc
            kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
            thresh = cv2.dilate(thresh, kernel, iterations=2)
            
            # Tạo ma trận uốn nắn bóp góc máy chiếu
            M_warp = self.get_warp_matrix()
            
            # Thực hiện phép che viền máy chiếu (Mask out) bằng cách uốn nắn luôn mặt nạ thresh chuyển động
            warped_thresh = cv2.warpPerspective(thresh, M_warp, (self.cam_width, self.cam_height))
            
            # Tìm danh sách các nhóm hình thể di động liên tiếp (contours)
            contours, _ = cv2.findContours(warped_thresh, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            
            detected_centroids = []
            
            # Lọc phân tích các vùng khối chuyển động lớn đủ điều kiện tương tác
            for cnt in contours:
                area = cv2.contourArea(cnt)
                if area > self.min_contour_area:
                    # Tính toán tâm tọa độ chuẩn xác của khối (Centroid)
                    moments = cv2.moments(cnt)
                    if moments["m00"] != 0:
                        cx = int(moments["m10"] / moments["m00"])
                        cy = int(moments["m01"] / moments["m00"])
                        detected_centroids.append((cx, cy, area))
            
            # Xử lý mô phỏng trỏ chuột ảo từ các điểm tâm tương tác phát hiện được
            now = time.time()
            if len(detected_centroids) > 0:
                # Tìm ra tâm chuyển động lớn nổi bật nhất để điều hướng chuột
                # (Đối với chế độ đa điểm rải rác, game nhận diện nhiều vết gợn cùng lúc 
                # rất tốt qua giả lập chuột chạm liên tục)
                best_blob = max(detected_centroids, key=lambda b: b[2])
                target_x = best_blob[0] / self.cam_width
                target_y = best_blob[1] / self.cam_height
                
                # Áp dụng bộ lọc mượt chuyển động chống run (Exponential Smoothing Filter)
                self.smoothed_x = self.smoothed_x + self.smoothing_factor * (target_x - self.smoothed_x)
                self.smoothed_y = self.smoothed_y + self.smoothing_factor * (target_y - self.smoothed_y)
                
                # Trực quan hóa tọa độ ảo
                # Khi có tương tác mới xuất hiện: Nhấp chuột xuống (Click Down)
                if not self.is_mouse_holding:
                    send_mouse_event(self.smoothed_x, self.smoothed_y, is_down=True, is_up=False, is_move=True)
                    self.is_mouse_holding = True
                else:
                    # Giữ kéo lê di chuyển mượt mà (Mouse Drag)
                    send_mouse_event(self.smoothed_x, self.smoothed_y, is_down=False, is_up=False, is_move=True)
                    
                self.last_active_time = now
            else:
                # Nếu không có chuyển động nào trong thời gian chờ -> Nhả chuột ra (Click Up)
                if self.is_mouse_holding and (now - self.last_active_time) > self.hold_timeout:
                    send_mouse_event(self.smoothed_x, self.smoothed_y, is_down=False, is_up=True, is_move=False)
                    self.is_mouse_holding = False

            # --- TRỰC QUAN GIAO DIỆN HIỂN THỊ TRONG WINDOWS APP ---
            # Vẽ giao diện chính
            display_frame = frame.copy()
            
            # Trực quan hóa vùng chiếu bóp phối cảnh để kiểm tra độ bắt
            # Vẽ các đường nối 4 góc hiệu chuẩn
            for i in range(4):
                curr_pt = tuple(self.points[i])
                next_pt = tuple(self.points[(i + 1) % 4])
                cv2.line(display_frame, curr_pt, next_pt, (0, 0, 255), 2)
                
                # Vẽ chấm tròn to để dễ thao tác kéo thả bằng chuột máy tính cấu hình
                color = (0, 255, 0) if i == self.selected_point_index else (0, 0, 255)
                cv2.circle(display_frame, curr_pt, 7, color, -1)
                cv2.putText(display_frame, f"Goc {i+1}", (curr_pt[0] - 25, curr_pt[1] - 15), 
                            cv2.FONT_HERSHEY_SIMPLEX, 0.45, (0, 255, 255), 1)

            # Đánh dấu vùng hoạt cảnh tâm chuột ảo màu xanh lá chuối
            if self.is_mouse_holding:
                # Ánh xạ ngược tọa độ đã làm mượt về hệ camera để vẻ
                draw_x = int(self.smoothed_x * self.cam_width)
                draw_y = int(self.smoothed_y * self.cam_height)
                
                # Áp dụng nghịch đảo ma trận bóp mép để vẽ chấm tròn đúng vị trí gốc của máy ảnh
                _, M_inv = cv2.invert(M_warp)
                pt_cam = cv2.perspectiveTransform(np.array([[[draw_x, draw_y]]], dtype=np.float32), M_inv)
                cx_c, cy_c = int(pt_cam[0][0][0]), int(pt_cam[0][0][1])
                
                # Vẽ biểu tượng tâm vẫy tay ảo trực quan cực dễ chịu
                cv2.circle(display_frame, (cx_c, cy_c), 14, (0, 255, 0), 2)
                cv2.circle(display_frame, (cx_c, cy_c), 4, (0, 255 ,0), -1)
                cv2.putText(display_frame, "DANG CHAM CHUOT VAY TAY", (cx_c + 15, cy_c + 5), 
                            cv2.FONT_HERSHEY_SIMPLEX, 0.45, (0, 255, 0), 1)

            # Vẽ thanh hướng dẫn lên màn hình điều khiển
            cv2.rectangle(display_frame, (0, 0), (self.cam_width, 42), (15, 23, 42), -1)
            status_text = "[MODE: GAME DANG CHAY] - Vay tay de choi!"
            if self.calibration_mode:
                status_text = "MODE: CONFIG 4 GOC - Keo tha cham Tron den viền may chieu. Phim S de luu!"
            cv2.putText(display_frame, status_text, (15, 26), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (255, 255, 255), 1)

            # Hiển thị lồng hoặc tách tùy biến
            if self.debug_mode:
                cv2.imshow(window_name, warped_thresh)
            else:
                cv2.imshow(window_name, display_frame)

            # Quản lý các phím nhấn tương tác tắt
            key = cv2.waitKey(1) & 0xFF
            if key == 27: # ESC để thoát
                break
            elif key == ord('c') or key == ord('C'):
                self.calibration_mode = not self.calibration_mode
                print(f"[*] Đã chuyển chế độ hiệu chuẩn: {self.calibration_mode}")
            elif key == ord('s') or key == ord('S'):
                self.save_calibration()
            elif key == ord('r') or key == ord('R'):
                # Cưỡng bức làm mốc ảnh nền tĩnh mới lập tức
                self.bg_accumulator = np.float32(gray_blurred)
                print("[+] Đã lập mốc nền tĩnh camera mới thành công!")
            elif key == ord('d') or key == ord('D'):
                self.debug_mode = not self.debug_mode

        # Giải phóng tài nguyên camera khi ngắt
        self.cap.release()
        cv2.destroyAllWindows()
        print("[+] Đã đóng hoàn toàn hệ thống cảm quang an toàn.")

if __name__ == "__main__":
    try:
        tracker = CameraProjectorTracker()
        tracker.run()
    except Exception as e:
        print(f"[-] Xảy ra lỗi hệ thống cục bộ: {e}")
        input("Nhấn Enter để kết thúc...")

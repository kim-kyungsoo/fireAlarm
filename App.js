//npx eas build --platform android --profile preview

import mqtt from "mqtt";
import { useEffect, useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import * as Notifications from "expo-notifications";
import { Platform } from 'react-native';
//import * as Permissions from 'expo-permissions';
import * as Device from "expo-device";

// 알림 핸들러 설정 (앱이 foreground일 때 알림 표시 방법)
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});
async function requestNotificationPermission() {
  
  //if (Platform.OS === 'android') {
    const { status } = await Notifications.requestPermissionsAsync();
    if (status !== 'granted') {
      alert('알림 권한이 필요합니다!');
      return false;
    }
  //}
  return true;
}
async function getPushToken() {
  const hasPermission = await requestNotificationPermission();
  if (!hasPermission) return null;

  try {
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== 'granted') {
      console.log("알림 권한 거부됨");
      return null;
    }

    if (Platform.OS === 'android') {
      // Android 채널 생성 (필수)
      await Notifications.setNotificationChannelAsync('default', {
        name: 'default',
        importance: Notifications.AndroidImportance.MAX,
      });
    }

    const tokenData = await Notifications.getExpoPushTokenAsync();
    console.log("Expo Push Token:", tokenData.data);
    return tokenData.data;
  } catch (e) {
    console.error("Push Token 가져오기 실패:", e);
    return null;
  }
}
export default function App() {
  // 초기 센서 상태
  const [sensorData, setSensorData] = useState({
    temperature: { grade: 0, label: "0℃ : 0" },
    co: { grade: 0, label: "0 ppm" },
    smoke: { grade: 0, label: "0 %" },
    fire: { grade: 0, label: "안전" },
  });
  const [logComm, setLogout]=useState('')
  // 시간 업데이트
  const [time, setTime] = useState(new Date());
  useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  //Alarm Receive
  const [expoPushToken, setExpoPushToken] = useState("");
  useEffect(() => {
    const registerPushToken = async () => {
      const token = await getPushToken();
      setLogout(`token=${token}`);
      if (!token) return;
      setExpoPushToken(token); // 상태에 저장
      const userId = "kskim"; // 사용자 아이디

      try {
        const response = await fetch("http://172.30.1.21:5000/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId, token }),
        });
        const data = await response.json();
        console.log("서버 응답:", data);
      } catch (error) {
        console.error("서버 통신 에러:", error);
      }
    };
    registerPushToken();

    //  알림 수신 리스너
    const subscription = Notifications.addNotificationReceivedListener(
      (notification) => {
        console.log("알림 수신:", notification);
      }
    );

    //사용자가 알림 클릭 시 처리
    const responseListener = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        console.log("사용자가 알림 클릭:", response.notification.request.content.data);
        // 예: 화면 이동 또는 데이터 조회
      }
    );

    return () => {
      subscription.remove();
      responseListener.remove();
    };
  }, []);

  // 센서별 등급에 따른 색상/글자색 배열
  const fire_color = [
    { backgroundColor: "blue", textColor: "white" },
    { backgroundColor: "#D3D3D3", textColor: "black" },
    { backgroundColor: "#ff7f00", textColor: "black" },
    { backgroundColor: "#E00000", textColor: "white" },
    { backgroundColor: "#852300", textColor: "white" },
    { backgroundColor: "#E00000", textColor: "white" },
  ];
  
  const statusText=["안전", "관심", "주의", "경고", "심각"]
   
  // MQTT 연결 및 메시지 처리
  useEffect(() => {
    const options = {
      protocol: 'wss',          // 명시적 WSS
      reconnectPeriod: 1000,    // 자동 재연결
      connectTimeout: 30 * 1000 // 연결 타임아웃
    };
    const client = mqtt.connect("wss://broker.emqx.io:8084/mqtt", options); // 브로커 주소
    //ws://broker.emqx.io:8083/mqtt
    //ws://220.81.251.2:1883/mqtt

    client.on("connect", () => {
      console.log("MQTT Connected");
      //client.subscribe("fire/status"); // 토픽 구독
      client.subscribe("fire/status", (err) => {
        if(err) console.log("Subscribe error:", err);
        else console.log("Subscribed to fire/status");
      });
       console.log("TOPIC: fire/status");
    });
  
    client.on("error", (err) => console.log("❌ MQTT Connection Error:", err));
    client.on("message", (topic, message) => {
      try {
        const data = JSON.parse(message.toString());
        //console.log(data);
        // 이전 값 유지하면서 업데이트
        setSensorData((prev) => ({
          temperature: data?.temperature ?? prev.temperature,
          co: data?.co ?? prev.co,
          smoke: data?.smoke ?? prev.smoke,
          fire: data?.fire ?? prev.fire,
        }));
      } catch (e) {
        console.log("Invalid message:", message.toString());
      }
    });

    return () => client.end();
  }, []);

  // 센서 배열: 각 센서별 등급 배열 연결
  const sensors = [
    { key: "temperature", label: "온도", colorArray: fire_color },
    { key: "co", label: "CO", colorArray: fire_color },
    { key: "smoke", label: "연기", colorArray: fire_color },
    { key: "fire", label: "화재감지", colorArray: fire_color },
  ];

  const grade_index = function(grade){
    switch (grade) {
      case 0:
      case 1:
        return grade;
      case 3:
        return 2;
      case 9:
        return 3;
      case 27:
        return 4;
      default:
        return 0;

    }
  }
  return (
    <View style={styles.container}>
      <Text style={styles.title}>화재감지시스템</Text>
      <Text style={styles.title}>{logComm}</Text>
      
      
      <View style={{ width: 160, alignItems: "flex-end", marginBottom: 20 }}>
        <Text style={styles.time}>{time.toLocaleTimeString()}</Text>
      </View>

      {sensors.map(sensor => {
        const grade = grade_index(sensorData[sensor.key].grade);
        const displayLabel = sensorData[sensor.key].label;
        const displayColor = sensor.colorArray[grade];
        const displayStatus = statusText[grade];

        return (
          <View key={sensor.key} style={styles.row}>
            <TouchableOpacity style={styles.label}>
              <Text style={styles.labelText}>{sensor.label}</Text>
            </TouchableOpacity>
            <View
              style={[
                styles.valueBox,
                { backgroundColor: displayColor.backgroundColor },
              ]}
            >
              <Text style={[styles.valueText, { color: displayColor.textColor }]}>
                {sensor.key === "fire" && grade===5 ? displayLabel
                        
                        : `${displayStatus}(${displayLabel})`}

              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}
//: sensor.key === "fire" ? displayStatus
async function registerForPushNotificationsAsync() {
  let token;
  if (Device.isDevice) {
    const { status: existingStatus } =
      await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== "granted") {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== "granted") {
      alert("푸시 알림 권한이 필요합니다!");
      return;
    }

    token = (await Notifications.getExpoPushTokenAsync()).data;
  } else {
    alert("푸시 알림은 실제 기기에서만 동작합니다");
  }

  return token;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#fff",
    paddingTop: 50,
    alignItems: "center",
  },
  title: {
    fontSize: 24,
    fontWeight: "bold",
    textDecorationLine: "underline",
    marginBottom: 20,
  },
  time: {
    fontSize: 14,
    textDecorationLine: "underline",  // 밑줄
  
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
  },
  label: {
    width: 80,
    height: 40,
    borderWidth: 1,
    borderColor: "#000",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 8,
    backgroundColor: "#fff",
  },
  labelText: {
    //fontWeight: "bold",
  },
  valueBox: {
    width: 160,
    height: 40,
    justifyContent: "center",
    alignItems: "center",
  },
  valueText: {
    //fontWeight: "bold",
  },
});
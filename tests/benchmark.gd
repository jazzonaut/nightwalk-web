extends SceneTree

func _initialize():
    call_deferred("measure")

func press(label):
    for b in root.find_children("*","Button",true,false):
        if b.is_visible_in_tree() and b.text==label:
            b.pressed.emit()
            return

func measure():
    change_scene_to_file("res://scenes/Main.tscn")
    await scene_changed
    await process_frame
    root.mode=Window.MODE_WINDOWED
    root.size=Vector2i(1920,1080)
    root.position=Vector2i(-3000,0)
    await create_timer(.7).timeout
    press("ENTER")
    await create_timer(.4).timeout
    var click=InputEventMouseButton.new()
    click.pressed=true
    click.button_index=MOUSE_BUTTON_LEFT
    root.find_child("DifficultyCards",true,false).get_child(0).gui_input.emit(click)
    Input.mouse_mode=Input.MOUSE_MODE_VISIBLE
    await create_timer(1.8).timeout
    var cam=root.get_camera_3d()
    var body=cam.get_parent().get_parent()
    key(KEY_TAB)
    await create_timer(.2).timeout
    Engine.max_fps=0
    var rid=root.get_viewport_rid()
    RenderingServer.viewport_set_measure_render_time(rid,true)
    print("DEVICE ", RenderingServer.get_video_adapter_name(), " ", root.size," ", root.scaling_3d_scale)
    var offset=cam.global_position.y-body.global_position.y
    for scene in ["street","skyline","sky","traversal"]:
        var height={"street":3,"skyline":260,"sky":300,"traversal":260}[scene]
        var pitch={"street":0.12,"skyline":-0.2,"sky":0.75,"traversal":-0.45}[scene]
        var frames=[]
        var gpu=[]
        var last=0
        for i in range(-600 if scene=="street" else -240,600):
            var z=-maxi(i,0) if scene=="traversal" else 0
            body.velocity=Vector3.ZERO
            body.position=Vector3(1,height-offset,z+8)
            body.rotation.y=-0.25+maxi(i,0)*0.00025
            cam.get_parent().rotation.x=pitch
            await process_frame
            var now=Time.get_ticks_usec()
            if i>=0:
                frames.append((now-last)*.001)
                gpu.append(RenderingServer.viewport_get_measured_render_time_gpu(rid))
            last=now
        print("POSE ",cam.global_position," ",cam.global_rotation, " ",cam.fov)
        print("RESULT ",JSON.stringify({"scene":scene,"frame":frames,"gpu":gpu}))
    quit()

func key(code):
    var event=InputEventKey.new()
    event.keycode=code
    event.physical_keycode=code
    event.pressed=true
    Input.parse_input_event(event)
    Input.flush_buffered_events()
    event=event.duplicate()
    event.pressed=false
    Input.parse_input_event(event)
    Input.flush_buffered_events()
